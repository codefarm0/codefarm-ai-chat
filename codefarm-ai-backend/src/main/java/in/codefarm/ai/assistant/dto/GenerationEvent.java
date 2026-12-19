package in.codefarm.ai.assistant.dto;

/** @param id counts from 1 within a generation, so a client can say where it stopped */
public record GenerationEvent(long id, String name, EventPayload data) {

    public static final String QUEUED = "generation_queued";
    public static final String STARTED = "generation_started";
    public static final String THINKING = "thinking_delta";
    public static final String CONTENT = "content_delta";
    public static final String CITATION = "citation";
    public static final String USAGE = "usage";
    public static final String COMPLETED = "generation_completed";
    public static final String FAILED = "generation_failed";
    public static final String CANCELLED = "generation_cancelled";
}
