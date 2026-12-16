package in.codefarm.ai.llm.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCapability;
import in.codefarm.ai.llm.ModelCatalog;
import in.codefarm.ai.llm.ModelRuntime;
import in.codefarm.ai.llm.dto.ModelResponse;
import in.codefarm.ai.llm.entity.ModelEntity;
import in.codefarm.ai.llm.repository.ModelRepository;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;

@Service
public class ModelCatalogService implements ModelCatalog {

    private final ModelRepository repository;
    private final ModelRuntime runtime;

    public ModelCatalogService(ModelRepository repository, ModelRuntime runtime) {
        this.repository = repository;
        this.runtime = runtime;
    }

    /**
     * If Ollama doesn't answer, nothing is known about its models, so none is called missing. The
     * health check already reports what is wrong.
     */
    public List<ModelResponse> list() {
        Optional<Set<String>> installed = runtime.installedModels();
        return models().stream()
                .map(m -> new ModelResponse(m.id(), m.displayName(), m.runtimeModel(), m.capabilities(),
                        m.contextWindow(), m.maxOutputTokens(), m.isDefault(),
                        installed.isEmpty() || installed.get().contains(m.runtimeModel())))
                .toList();
    }

    @Override
    public Model get(String modelId) {
        return find(modelId)
                .orElseThrow(() -> new ApiException(ErrorCode.MODEL_NOT_FOUND, "No model called " + modelId + "."));
    }

    @Override
    public Optional<Model> find(String modelId) {
        return models().stream().filter(m -> m.id().equals(modelId)).findFirst();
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
                entity.keepAlive(),
                entity.defaultModel());
    }
}
