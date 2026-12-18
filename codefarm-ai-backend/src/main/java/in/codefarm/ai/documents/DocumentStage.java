package in.codefarm.ai.documents;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum DocumentStage {
    @JsonProperty("queued") QUEUED,
    @JsonProperty("extracting") EXTRACTING,
    @JsonProperty("chunking") CHUNKING,
    @JsonProperty("embedding") EMBEDDING
}
