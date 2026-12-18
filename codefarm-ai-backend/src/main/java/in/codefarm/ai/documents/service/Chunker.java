package in.codefarm.ai.documents.service;

import in.codefarm.ai.documents.repository.ChunkRepository.NewChunk;
import in.codefarm.ai.documents.service.ExtractedText.Block;
import in.codefarm.ai.llm.TokenEstimate;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * Joins blocks into chunks of about 500 tokens: enough to understand one without the rest, and little
 * enough to be about one thing. Breaks where the text does.
 */
final class Chunker {

    static final int MAX_TOKENS = 500;
    /** A section shorter than this is joined with the next one. */
    static final int MIN_TOKENS = 100;
    /** Repeated from the chunk before, if a section is split, so that no sentence loses its beginning. */
    static final int OVERLAP_TOKENS = 60;

    private Chunker() {}

    static List<NewChunk> split(List<Block> blocks) {
        List<NewChunk> chunks = new ArrayList<>();
        StringBuilder text = new StringBuilder();
        Block first = null;
        String heading = null;
        for (Block whole : blocks) {
            for (Block block : pieces(whole)) {
                double size = TokenEstimate.units(text.toString());
                boolean sameSection = first != null
                        && Objects.equals(heading, block.heading()) && Objects.equals(first.page(), block.page());
                boolean full = size + TokenEstimate.units(block.text()) > MAX_TOKENS;
                if (first != null && (full || !sameSection && size >= MIN_TOKENS)) {
                    chunks.add(new NewChunk(text.toString(), heading, first.page()));
                    String overlap = sameSection ? lastSentences(text.toString()) : "";
                    text.setLength(0);
                    text.append(overlap);
                    first = null;
                }
                if (!text.isEmpty()) {
                    text.append("\n\n");
                }
                text.append(block.text());
                heading = first == null ? block.heading() : shared(heading, block.heading());
                first = first == null ? block : first;
            }
        }
        if (first != null) {
            chunks.add(new NewChunk(text.toString(), heading, first.page()));
        }
        return chunks;
    }

    /** What a chunk made of several sections is about: "A > B" and "A > C" share "A". */
    private static String shared(String one, String other) {
        if (one == null || other == null) {
            return null;
        }
        String[] a = one.split(" > ");
        String[] b = other.split(" > ");
        int same = 0;
        while (same < Math.min(a.length, b.length) && a[same].equals(b[same])) {
            same++;
        }
        return same == 0 ? null : String.join(" > ", List.of(a).subList(0, same));
    }

    /** A block that is too long is split at lines, then at sentences, then at words, then anywhere. */
    private static List<Block> pieces(Block block) {
        double limit = MAX_TOKENS - OVERLAP_TOKENS;
        if (TokenEstimate.units(block.text()) <= limit) {
            return List.of(block);
        }
        return pieces(block.text(), limit, 0).stream().map(text -> new Block(text, block.heading(), block.page())).toList();
    }

    private static final String[] BOUNDARIES = {"(?<=\\n)", "(?<=[.!?।。！？])\\s*(?=\\S)", "(?<=\\s)", "(?<=\\G.{200})"};

    private static List<String> pieces(String text, double limit, int boundary) {
        List<String> result = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        double size = 0;
        for (String part : text.split(boundary == 3 ? "(?s)" + BOUNDARIES[3] : BOUNDARIES[boundary])) {
            double partSize = TokenEstimate.units(part);
            if (size + partSize > limit && !current.isEmpty()) {
                result.add(current.toString().strip());
                current.setLength(0);
                size = 0;
            }
            if (partSize > limit && boundary < BOUNDARIES.length - 1) {
                result.addAll(pieces(part, limit, boundary + 1));
            } else {
                if (boundary == 1 && !current.isEmpty()) {
                    current.append(' ');
                }
                current.append(part);
                size += partSize;
            }
        }
        result.add(current.toString().strip());
        return result.stream().filter(piece -> !piece.isBlank()).toList();
    }

    private static String lastSentences(String text) {
        String[] sentences = text.split("(?<=[.!?।。！？\\n])\\s*(?=\\S)");
        String overlap = "";
        for (int i = sentences.length - 1; i >= 0; i--) {
            String longer = sentences[i] + (overlap.isEmpty() ? "" : " " + overlap);
            if (TokenEstimate.units(longer) > OVERLAP_TOKENS) {
                break;
            }
            overlap = longer;
        }
        return overlap.strip();
    }
}
