package in.codefarm.ai.llm.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCapability;
import in.codefarm.ai.llm.ModelCatalog;
import in.codefarm.ai.llm.dto.ModelResponse;
import in.codefarm.ai.llm.entity.ModelEntity;
import in.codefarm.ai.llm.repository.ModelRepository;
import java.util.List;
import java.util.Locale;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;

@Service
public class ModelCatalogService implements ModelCatalog {

    private final ModelRepository repository;

    public ModelCatalogService(ModelRepository repository) {
        this.repository = repository;
    }

    /** {@code available} is always true until Milestone 2 asks Ollama what is installed. */
    public List<ModelResponse> list() {
        return models().stream()
                .map(m -> new ModelResponse(m.id(), m.displayName(), m.runtimeModel(), m.capabilities(),
                        m.contextWindow(), m.maxOutputTokens(), m.isDefault(), true))
                .toList();
    }

    @Override
    public Model get(String modelId) {
        return models().stream()
                .filter(m -> m.id().equals(modelId))
                .findFirst()
                .orElseThrow(() -> new ApiException(ErrorCode.MODEL_NOT_FOUND, "No model called " + modelId + "."));
    }

    @Override
    public Model defaultModel() {
        return models().stream().filter(Model::isDefault).findFirst().orElseThrow();
    }

    private List<Model> models() {
        return repository.findByEnabledTrueOrderBySortOrder().stream().map(ModelCatalogService::toModel).toList();
    }

    private static Model toModel(ModelEntity entity) {
        return new Model(
                entity.id(),
                entity.displayName(),
                entity.runtimeModel(),
                entity.capabilities().stream()
                        .map(c -> ModelCapability.valueOf(c.toUpperCase(Locale.ROOT)))
                        .collect(Collectors.toUnmodifiableSet()),
                entity.contextWindow(),
                entity.maxOutputTokens(),
                entity.defaultModel());
    }
}
