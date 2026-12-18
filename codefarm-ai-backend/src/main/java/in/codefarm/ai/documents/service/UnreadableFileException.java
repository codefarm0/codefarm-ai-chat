package in.codefarm.ai.documents.service;

import in.codefarm.ai.documents.DocumentErrorCode;

/** The message is shown to the user. */
class UnreadableFileException extends RuntimeException {

    private final DocumentErrorCode code;

    UnreadableFileException(DocumentErrorCode code, String message, Throwable cause) {
        super(message, cause);
        this.code = code;
    }

    DocumentErrorCode code() {
        return code;
    }
}
