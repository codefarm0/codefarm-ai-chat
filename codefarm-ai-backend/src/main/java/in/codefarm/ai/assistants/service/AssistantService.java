package in.codefarm.ai.assistants.service;

import in.codefarm.ai.assistants.Assistants;
import in.codefarm.ai.assistants.dto.AssistantResponse;
import in.codefarm.ai.assistants.dto.CreateAssistantRequest;
import in.codefarm.ai.assistants.dto.UpdateAssistantRequest;
import in.codefarm.ai.assistants.repository.AssistantRepository;
import in.codefarm.ai.assistants.repository.AssistantRepository.AssistantRow;
import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCatalog;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class AssistantService implements Assistants {

    /** The version of an assistant the user wrote. Its text is in the row, and changes with it. */
    static final String CUSTOM_VERSION = "assistant/custom";
    /**
     * What a policy may list: the contract's {@code ToolName}. Kept here, because the tools module
     * already depends on this one through the chat. A test checks that it matches the built-in tools.
     */
    static final Set<String> BUILT_IN_TOOLS =
            Set.of("calculator", "current_time", "model_info", "document_search", "save_note", "web_search", "read_page");

    private final AssistantRepository assistants;
    private final ModelCatalog models;
    private final Map<String, String> prompts = new ConcurrentHashMap<>();

    AssistantService(AssistantRepository assistants, ModelCatalog models) {
        this.assistants = assistants;
        this.models = models;
    }

    public List<AssistantResponse> list(UUID userId) {
        return assistants.findAll(userId).stream().map(this::toResponse).toList();
    }

    public AssistantResponse get(UUID userId, UUID id) {
        return toResponse(assistants.find(userId, id).orElseThrow(AssistantService::notFound));
    }

    @Transactional
    public AssistantResponse create(UUID userId, CreateAssistantRequest request) {
        List<String> allowed = checkedTools(request.allowedTools() == null ? List.of() : request.allowedTools());
        String model = request.defaultModelId() == null ? null : models.get(request.defaultModelId()).id();
        return toResponse(assistants.insert(userId, request.name().strip(),
                request.description() == null ? "" : request.description().strip(), request.instructions().strip(), model, allowed));
    }

    @Transactional
    public AssistantResponse update(UUID userId, UUID id, UpdateAssistantRequest request) {
        AssistantRow row = ownOnly(userId, id);
        if (request.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Nothing to change.");
        }
        assistants.update(userId, id,
                request.name() == null ? row.name() : request.name().strip(),
                request.description() == null ? row.description() : request.description().strip(),
                request.instructions() == null ? row.instructions() : request.instructions().strip(),
                request.defaultModelId() == null ? row.defaultModelId() : checkedModel(request.defaultModelId()),
                request.allowedTools() == null ? row.allowedTools() : checkedTools(request.allowedTools()));
        return get(userId, id);
    }

    /** Chats that used it go on with the general assistant: the database clears their reference. */
    @Transactional
    public void delete(UUID userId, UUID id) {
        ownOnly(userId, id);
        assistants.delete(userId, id);
    }

    @Override
    public Optional<Profile> find(UUID userId, UUID assistantId) {
        return assistants.find(userId, assistantId).map(row -> new Profile(
                row.id(),
                row.name(),
                instructions(row),
                row.builtIn() ? "assistant/" + row.prompt() : CUSTOM_VERSION,
                offered(row.defaultModelId()),
                Set.copyOf(row.allowedTools()),
                row.builtIn()));
    }

    private AssistantRow ownOnly(UUID userId, UUID id) {
        AssistantRow row = assistants.find(userId, id).orElseThrow(AssistantService::notFound);
        if (row.builtIn()) {
            throw new ApiException(ErrorCode.FORBIDDEN, "Built-in assistants can't be changed. Duplicate it to make your own.");
        }
        return row;
    }

    /** Only built-in tools: those of MCP servers come and go, and an assistant shouldn't depend on them. */
    private List<String> checkedTools(List<String> names) {
        Set<String> known = BUILT_IN_TOOLS;
        Set<String> seen = new HashSet<>();
        for (String name : names) {
            if (name == null || !known.contains(name)) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "There is no built-in tool called \"%s\".".formatted(name));
            }
            if (!seen.add(name)) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "\"%s\" is listed twice.".formatted(name));
            }
        }
        return List.copyOf(names);
    }

    private String checkedModel(JsonNode modelId) {
        if (modelId.isNull()) {
            return null;
        }
        if (!modelId.isString()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "The model must be an id or null.");
        }
        return models.get(modelId.stringValue()).id();
    }

    /** A model can be switched off after an assistant chose it. */
    private String offered(String modelId) {
        return modelId == null ? null : models.find(modelId).map(Model::id).orElse(null);
    }

    private String instructions(AssistantRow row) {
        return row.builtIn() ? prompts.computeIfAbsent(row.prompt(), AssistantService::read) : row.instructions();
    }

    private AssistantResponse toResponse(AssistantRow row) {
        return new AssistantResponse(row.id(), row.name(), row.description(), instructions(row), offered(row.defaultModelId()),
                row.allowedTools(), row.builtIn(), row.createdAt(), row.updatedAt());
    }

    private static String read(String prompt) {
        try {
            return new ClassPathResource("prompts/" + prompt + ".md").getContentAsString(StandardCharsets.UTF_8).strip();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static ApiException notFound() {
        return new ApiException(ErrorCode.NOT_FOUND, "This assistant doesn't exist.");
    }
}
