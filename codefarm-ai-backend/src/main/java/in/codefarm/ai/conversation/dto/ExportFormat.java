package in.codefarm.ai.conversation.dto;

public enum ExportFormat {
    MARKDOWN("md"),
    JSON("json");

    private final String extension;

    ExportFormat(String extension) {
        this.extension = extension;
    }

    public String extension() {
        return extension;
    }
}
