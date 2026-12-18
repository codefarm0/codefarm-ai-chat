package in.codefarm.ai.common;

import org.springframework.http.HttpStatus;

/** The stable {@code code} of every error response. A contract test keeps it equal to openapi.yaml. */
public enum ErrorCode {
    UNAUTHENTICATED(HttpStatus.UNAUTHORIZED, "Not signed in"),
    FORBIDDEN(HttpStatus.FORBIDDEN, "Not allowed"),
    NOT_FOUND(HttpStatus.NOT_FOUND, "Not found"),
    VALIDATION_FAILED(HttpStatus.BAD_REQUEST, "Invalid request"),
    CONFLICT(HttpStatus.CONFLICT, "Conflict"),
    GENERATION_ACTIVE(HttpStatus.CONFLICT, "An answer is already being generated"),
    GENERATION_ENDED(HttpStatus.CONFLICT, "The answer has already ended"),
    CONTEXT_TOO_LARGE(HttpStatus.CONTENT_TOO_LARGE, "Message too large"),
    MODEL_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "The model is unavailable"),
    MODEL_BUSY(HttpStatus.SERVICE_UNAVAILABLE, "The model is busy"),
    MODEL_NOT_FOUND(HttpStatus.BAD_REQUEST, "Unknown model"),
    INTERRUPTED(HttpStatus.INTERNAL_SERVER_ERROR, "The answer was interrupted"),
    TOOL_LIMIT_REACHED(HttpStatus.INTERNAL_SERVER_ERROR, "Too many tool calls"),
    FILE_TOO_LARGE(HttpStatus.CONTENT_TOO_LARGE, "File too large"),
    UNSUPPORTED_FILE_TYPE(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Unsupported file type"),
    ATTACHMENT_NOT_READY(HttpStatus.CONFLICT, "A file isn't ready"),
    STORAGE_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "The file storage is unavailable"),
    INTERNAL(HttpStatus.INTERNAL_SERVER_ERROR, "Something went wrong");

    private final HttpStatus status;
    private final String title;

    ErrorCode(HttpStatus status, String title) {
        this.status = status;
        this.title = title;
    }

    public HttpStatus status() {
        return status;
    }

    public String title() {
        return title;
    }
}
