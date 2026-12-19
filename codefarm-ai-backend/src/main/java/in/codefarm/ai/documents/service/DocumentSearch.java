package in.codefarm.ai.documents.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.documents.dto.DocumentSearchResponse;
import in.codefarm.ai.documents.repository.PassageQuery;
import in.codefarm.ai.llm.EmbeddingGateway;
import in.codefarm.ai.documents.Passage;
import in.codefarm.ai.documents.Scope;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class DocumentSearch {

    private static final Logger log = LoggerFactory.getLogger(DocumentSearch.class);

    private final EmbeddingGateway embeddings;
    private final PassageQuery passages;

    DocumentSearch(EmbeddingGateway embeddings, PassageQuery passages) {
        this.embeddings = embeddings;
        this.passages = passages;
    }

    /** Still finds words while Ollama is down. */
    public DocumentSearchResponse search(UUID userId, String text, int limit) {
        String question = text.strip();
        if (question.length() < 2 || question.length() > 500) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Use between 2 and 500 characters.");
        }
        if (limit < 1 || limit > 30) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "The limit must be between 1 and 30.");
        }
        float[] embedding = null;
        try {
            embedding = embeddings.embedQuestion(question);
        } catch (ApiException e) {
            log.warn("Searching by words only: {}", e.getMessage());
        }
        return new DocumentSearchResponse(
                passages.search(userId, question, embedding, embeddings.model(), Scope.everythingButChats(), null, limit), embedding != null);
    }

    /** For an answer. Without the embedding model, by words only. */
    public List<Passage> retrieve(UUID userId, String question, Scope scope, List<UUID> only, int limit) {
        float[] embedding = null;
        try {
            embedding = embeddings.embedQuestion(question);
        } catch (ApiException e) {
            log.warn("Retrieving by words only: {}", e.getMessage());
        }
        return passages.search(userId, question, embedding, embeddings.model(), scope, only, limit);
    }
}
