package in.codefarm.ai.documents.service;

import in.codefarm.ai.documents.DocumentErrorCode;
import in.codefarm.ai.documents.service.ExtractedText.Block;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.apache.pdfbox.text.PDFTextStripper;

/** Gets the text out of a file, in blocks that shouldn't be torn apart. */
final class TextExtractor {

    private static final Pattern HEADING = Pattern.compile("^ {0,3}(#{1,6})\\s+(.+?)\\s*#*$");
    private static final Pattern FENCE = Pattern.compile("^ {0,3}(`{3,}|~{3,}).*$");

    private TextExtractor() {}

    static ExtractedText extract(FileType type, byte[] content) {
        return switch (type) {
            case PDF -> pdf(content);
            case MARKDOWN -> new ExtractedText(markdown(decode(content)), null);
            case TEXT -> new ExtractedText(paragraphs(decode(content), null), null);
        };
    }

    private static ExtractedText pdf(byte[] content) {
        try (PDDocument document = Loader.loadPDF(content)) {
            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);
            stripper.setParagraphStart("\n");
            List<Block> blocks = new ArrayList<>();
            for (int page = 1; page <= document.getNumberOfPages(); page++) {
                stripper.setStartPage(page);
                stripper.setEndPage(page);
                // Postgres can't store a zero character, and broken fonts produce some.
                blocks.addAll(paragraphs(stripper.getText(document).replace("\0", ""), page));
            }
            return new ExtractedText(blocks, document.getNumberOfPages());
        } catch (InvalidPasswordException e) {
            throw new UnreadableFileException(DocumentErrorCode.EXTRACTION_FAILED, "This PDF is protected with a password.", e);
        } catch (IOException | RuntimeException e) {
            // Damaged files make the parser fail in many ways.
            throw new UnreadableFileException(DocumentErrorCode.EXTRACTION_FAILED, "This file couldn't be read. It may be damaged.", e);
        }
    }

    private static List<Block> paragraphs(String text, Integer page) {
        List<Block> blocks = new ArrayList<>();
        for (String paragraph : text.split("\\R\\s*\\R")) {
            add(blocks, paragraph, null, page);
        }
        return blocks;
    }

    /** Headings stay in the text too, because they say what follows. */
    private static List<Block> markdown(String text) {
        List<Block> blocks = new ArrayList<>();
        String[] headings = new String[6];
        StringBuilder current = new StringBuilder();
        String path = null;
        String fence = null;
        for (String line : text.lines().toList()) {
            Matcher opening = FENCE.matcher(line);
            if (fence != null) {
                current.append(line).append('\n');
                if (opening.matches() && opening.group(1).startsWith(fence) && line.strip().equals(opening.group(1))) {
                    fence = null;
                }
                continue;
            }
            Matcher heading = HEADING.matcher(line);
            if (opening.matches()) {
                fence = opening.group(1);
                current.append(line).append('\n');
            } else if (heading.matches()) {
                add(blocks, current.toString(), path, null);
                current.setLength(0);
                int level = heading.group(1).length();
                headings[level - 1] = heading.group(2);
                for (int deeper = level; deeper < headings.length; deeper++) {
                    headings[deeper] = null;
                }
                path = String.join(" > ", java.util.Arrays.stream(headings).filter(java.util.Objects::nonNull).toList());
                current.append(line).append('\n');
            } else if (line.isBlank()) {
                // A heading alone is no block. It waits for its first paragraph.
                if (!HEADING.matcher(current.toString().strip()).matches()) {
                    add(blocks, current.toString(), path, null);
                    current.setLength(0);
                }
            } else {
                current.append(line).append('\n');
            }
        }
        add(blocks, current.toString(), path, null);
        return blocks;
    }

    private static void add(List<Block> blocks, String text, String heading, Integer page) {
        if (!text.isBlank()) {
            blocks.add(new Block(text.strip(), heading, page));
        }
    }

    /** UTF-8, or the old Windows encoding if it isn't that. */
    private static String decode(byte[] content) {
        String text;
        try {
            text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(content)).toString();
        } catch (CharacterCodingException e) {
            text = new String(content, Charset.forName("windows-1252"));
        }
        return text.startsWith("﻿") ? text.substring(1) : text;
    }
}
