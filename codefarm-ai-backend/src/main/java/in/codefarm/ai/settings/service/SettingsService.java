package in.codefarm.ai.settings.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCatalog;
import in.codefarm.ai.settings.UserPreferences;
import in.codefarm.ai.settings.dto.SettingsResponse;
import in.codefarm.ai.settings.dto.UpdateSettingsRequest;
import in.codefarm.ai.settings.entity.SettingsEntity;
import in.codefarm.ai.settings.repository.SettingsRepository;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class SettingsService implements UserPreferences {

    private final SettingsRepository settings;
    private final ModelCatalog models;

    public SettingsService(SettingsRepository settings, ModelCatalog models) {
        this.settings = settings;
        this.models = models;
    }

    @Transactional
    public SettingsResponse get(UUID userId) {
        settings.createIfMissing(userId);
        SettingsEntity s = settings.find(userId).orElseThrow();
        return new SettingsResponse(s.customInstructions(), offered(s).map(Model::id).orElse(null), s.memoryEnabled(), s.updatedAt());
    }

    @Transactional
    public SettingsResponse update(UUID userId, UpdateSettingsRequest request) {
        if (request.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Nothing to change.");
        }
        settings.createIfMissing(userId);
        settings.update(
                userId,
                request.customInstructions() == null ? null : request.customInstructions().strip(),
                request.defaultModelId() != null,
                request.defaultModelId() == null ? null : checkedModelId(request.defaultModelId()),
                request.memoryEnabled());
        return get(userId);
    }

    @Override
    public Model modelForNewChats(UUID userId) {
        return settings.find(userId).flatMap(this::offered).orElseGet(models::defaultModel);
    }

    @Override
    public String customInstructions(UUID userId) {
        return settings.find(userId).map(SettingsEntity::customInstructions).orElse("");
    }

    @Override
    public boolean memoryEnabled(UUID userId) {
        return settings.find(userId).map(SettingsEntity::memoryEnabled).orElse(true);
    }

    /** A model can be switched off after somebody chose it. */
    private Optional<Model> offered(SettingsEntity s) {
        return s.defaultModelId() == null ? Optional.empty() : models.find(s.defaultModelId());
    }

    private String checkedModelId(JsonNode modelId) {
        if (modelId.isNull()) {
            return null;
        }
        if (!modelId.isString()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "The model must be an id or null.");
        }
        return models.get(modelId.stringValue()).id();
    }
}
