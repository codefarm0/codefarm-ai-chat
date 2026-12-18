package in.codefarm.ai.documents;

/** Why a file couldn't be processed. */
public enum DocumentErrorCode {
    NO_TEXT_FOUND,
    EXTRACTION_FAILED,
    EMBEDDING_UNAVAILABLE
}
