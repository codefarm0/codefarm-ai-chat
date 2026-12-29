package in.codefarm.ai.memory.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.llm.EmbeddingGateway;
import in.codefarm.ai.memory.Memories;
import in.codefarm.ai.memory.dto.CreateMemoryRequest;
import in.codefarm.ai.memory.dto.MemoryOrigin;
import in.codefarm.ai.memory.dto.MemoryResponse;
import in.codefarm.ai.memory.dto.MemoryStatus;
import in.codefarm.ai.memory.dto.UpdateMemoryRequest;
import in.codefarm.ai.memory.repository.MemoryRepository;
import in.codefarm.ai.memory.repository.MemoryRepository.Match;
import in.codefarm.ai.memory.repository.MemoryRepository.MemoryRow;
import in.codefarm.ai.memory.repository.MemoryRepository.Unembedded;
import in.codefarm.ai.settings.UserPreferences;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MemoryService implements Memories {

    private static final Logger log = LoggerFactory.getLogger(MemoryService.class);

    static final String SECRET = "This looks like a password or a key. Memories go into other chats, so they never keep one.";
    private static final String SAME = "You already have this memory.";
    /** Embedded on their first use. Memories are short, so this is one quick call. */
    private static final int EMBED_AT_ONCE = 50;

    private final MemoryRepository memories;
    private final Conversations conversations;
    private final UserPreferences preferences;
    private final EmbeddingGateway embeddings;
    private final JobQueue jobs;
    private final MemoryProperties properties;

    MemoryService(
            MemoryRepository memories,
            Conversations conversations,
            UserPreferences preferences,
            EmbeddingGateway embeddings,
            JobQueue jobs,
            MemoryProperties properties) {
        this.memories = memories;
        this.conversations = conversations;
        this.preferences = preferences;
        this.embeddings = embeddings;
        this.jobs = jobs;
        this.properties = properties;
    }

    // ---------- What the user does under Settings ----------

    public List<MemoryResponse> list(UUID userId) {
        List<MemoryRow> rows = memories.findAll(userId);
        Map<UUID, String> titles = conversations.titles(userId,
                rows.stream().map(MemoryRow::sourceConversationId).filter(Objects::nonNull).distinct().toList());
        return rows.stream().map(r -> toResponse(r, titles)).toList();
    }

    @Transactional
    public MemoryResponse create(UUID userId, CreateMemoryRequest request) {
        String content = checked(request.content());
        return memories.insert(userId, content, MemoryOrigin.EXPLICIT, MemoryStatus.ACTIVE, null, null)
                .map(row -> toResponse(userId, row))
                .orElseThrow(() -> new ApiException(ErrorCode.CONFLICT, SAME));
    }

    @Transactional
    public MemoryResponse update(UUID userId, UUID id, UpdateMemoryRequest request) {
        // Found first, so that another user's id says only "not found".
        MemoryRow memory = memories.find(userId, id).orElseThrow(MemoryService::notFound);
        if (request.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Nothing to change.");
        }
        if (request.status() == MemoryStatus.CANDIDATE) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "A memory can be active or paused.");
        }
        if (request.content() != null) {
            String content = checked(request.content());
            if (memories.findSame(userId, content).filter(same -> !same.id().equals(id)).isPresent()) {
                throw new ApiException(ErrorCode.CONFLICT, SAME);
            }
            if (!content.equals(memory.content())) {
                try {
                    memories.updateContent(userId, id, content);
                } catch (DuplicateKeyException e) {
                    throw new ApiException(ErrorCode.CONFLICT, SAME, e);
                }
            }
        }
        if (request.status() != null && request.status() != memory.status()) {
            memories.updateStatus(userId, id, request.status());
        }
        return memories.find(userId, id).map(row -> toResponse(userId, row)).orElseThrow(MemoryService::notFound);
    }

    public void delete(UUID userId, UUID id) {
        if (!memories.delete(userId, id)) {
            throw notFound();
        }
    }

    public void deleteAll(UUID userId) {
        memories.deleteAll(userId);
    }

    // ---------- What chats do ----------

    @Override
    public Recall relevant(UUID userId, String request, int limit) {
        if (!preferences.memoryEnabled(userId) || limit <= 0 || memories.countActive(userId) == 0) {
            return Recall.NONE;
        }
        float[] question = null;
        try {
            embedMissing(userId, false);
            question = embeddings.embedQuestion(request);
        } catch (RuntimeException e) {
            log.warn("Memories are found by their words only: {}", e.getMessage());
        }
        List<Match> all = memories.compare(userId, request, question, embeddings.model(), List.of(MemoryStatus.ACTIVE.name()));
        List<String> chosen = all.stream()
                .filter(m -> m.similarity() != null ? m.similarity() >= properties.minSimilarity() : m.sharesWords())
                .limit(limit)
                .map(Match::content)
                .toList();
        return new Recall(chosen, all.size());
    }

    @Override
    @Transactional
    public Saved remember(UUID userId, UUID conversationId, UUID messageId, String content) {
        if (!preferences.memoryEnabled(userId)) {
            return Saved.OFF;
        }
        if (conversations.isTemporary(conversationId)) {
            return Saved.TEMPORARY;
        }
        if (Sensitive.secret(content)) {
            return Saved.SECRET;
        }
        // Asking again brings back a paused memory, and accepts a suggestion.
        memories.findSame(userId, content).ifPresentOrElse(
                same -> memories.updateStatus(userId, same.id(), MemoryStatus.ACTIVE),
                () -> memories.insert(userId, content, MemoryOrigin.EXPLICIT, MemoryStatus.ACTIVE, conversationId, messageId));
        return Saved.SAVED;
    }

    @Override
    public void answered(UUID userId, UUID conversationId, UUID questionId, UUID answerId, String question) {
        if (properties.suggestions()
                && Suggestions.worthAsking(question)
                && preferences.memoryEnabled(userId)
                && !conversations.isTemporary(conversationId)) {
            SuggestJob.enqueue(jobs, userId, conversationId, questionId, answerId);
        }
    }

    /** Gives memories that have no vector of the current model one. Throws if the model can't be used. */
    void embedMissing(UUID userId, boolean suggestions) {
        List<Unembedded> missing = memories.findUnembedded(userId, embeddings.model(), suggestions, EMBED_AT_ONCE);
        if (missing.isEmpty()) {
            return;
        }
        List<float[]> vectors = embeddings.embedPassages(missing.stream().map(Unembedded::content).toList());
        for (int i = 0; i < missing.size(); i++) {
            memories.saveEmbedding(userId, missing.get(i).id(), missing.get(i).content(), embeddings.model(), vectors.get(i));
        }
    }

    private static String checked(String content) {
        String text = content.strip();
        if (Sensitive.secret(text)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, SECRET);
        }
        return text;
    }

    private MemoryResponse toResponse(UUID userId, MemoryRow row) {
        UUID source = row.sourceConversationId();
        return toResponse(row, source == null ? Map.of() : conversations.titles(userId, List.of(source)));
    }

    private static MemoryResponse toResponse(MemoryRow row, Map<UUID, String> titles) {
        String title = row.sourceConversationId() == null ? null : titles.get(row.sourceConversationId());
        return new MemoryResponse(row.id(), row.content(), row.origin(), row.status(),
                title == null ? null : new MemoryResponse.Source(row.sourceConversationId(), title),
                row.createdAt(), row.updatedAt());
    }

    private static ApiException notFound() {
        return new ApiException(ErrorCode.NOT_FOUND, "This memory doesn't exist.");
    }
}
