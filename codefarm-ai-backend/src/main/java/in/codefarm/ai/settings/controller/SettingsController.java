package in.codefarm.ai.settings.controller;

import in.codefarm.ai.identity.CurrentUser;
import in.codefarm.ai.settings.dto.SettingsResponse;
import in.codefarm.ai.settings.dto.UpdateSettingsRequest;
import in.codefarm.ai.settings.service.SettingsService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/settings")
class SettingsController {

    private final SettingsService settings;
    private final CurrentUser currentUser;

    SettingsController(SettingsService settings, CurrentUser currentUser) {
        this.settings = settings;
        this.currentUser = currentUser;
    }

    @GetMapping
    SettingsResponse getSettings() {
        return settings.get(currentUser.id());
    }

    @PatchMapping
    SettingsResponse updateSettings(@Valid @RequestBody UpdateSettingsRequest request) {
        return settings.update(currentUser.id(), request);
    }
}
