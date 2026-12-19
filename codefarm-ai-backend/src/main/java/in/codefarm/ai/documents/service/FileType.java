package in.codefarm.ai.documents.service;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;

/** The file types that can be read. The extension has to fit the content. */
enum FileType {
    PDF("application/pdf"),
    MARKDOWN("text/markdown"),
    TEXT("text/plain");

    private static final byte[] PDF_START = "%PDF-".getBytes(StandardCharsets.US_ASCII);

    final String mimeType;

    FileType(String mimeType) {
        this.mimeType = mimeType;
    }

    static Optional<FileType> of(String fileName, byte[] content) {
        FileType type = switch (extension(fileName)) {
            case "pdf" -> PDF;
            // MDX is Markdown with components. Its imports and tags are left out when it is read.
            case "md", "markdown", "mdx" -> MARKDOWN;
            case "txt" -> TEXT;
            default -> null;
        };
        boolean isPdf = content.length >= PDF_START.length
                && Arrays.equals(content, 0, PDF_START.length, PDF_START, 0, PDF_START.length);
        // Text never contains a zero byte. A renamed image or program does.
        return Optional.ofNullable(type).filter(t -> t == PDF ? isPdf : !isPdf && !containsZero(content));
    }

    private static String extension(String fileName) {
        int dot = fileName.lastIndexOf('.');
        return dot < 0 ? "" : fileName.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    static FileType ofMimeType(String mimeType) {
        return Arrays.stream(values()).filter(t -> t.mimeType.equals(mimeType)).findFirst().orElseThrow();
    }

    private static boolean containsZero(byte[] content) {
        for (byte b : content) {
            if (b == 0) {
                return true;
            }
        }
        return false;
    }
}
