package in.codefarm.ai.assistants.controller;

import in.codefarm.ai.assistants.dto.AssistantResponse;
import in.codefarm.ai.assistants.dto.CreateAssistantRequest;
import in.codefarm.ai.assistants.dto.UpdateAssistantRequest;
import in.codefarm.ai.assistants.service.AssistantService;
import in.codefarm.ai.identity.CurrentUser;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/assistants")
class AssistantController {

    private final AssistantService assistants;
    private final CurrentUser currentUser;

    AssistantController(AssistantService assistants, CurrentUser currentUser) {
        this.assistants = assistants;
        this.currentUser = currentUser;
    }

    @GetMapping
    List<AssistantResponse> listAssistants() {
        return assistants.list(currentUser.id());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    AssistantResponse createAssistant(@Valid @RequestBody CreateAssistantRequest request) {
        return assistants.create(currentUser.id(), request);
    }

    @GetMapping("/{assistantId}")
    AssistantResponse getAssistant(@PathVariable UUID assistantId) {
        return assistants.get(currentUser.id(), assistantId);
    }

    @PatchMapping("/{assistantId}")
    AssistantResponse updateAssistant(@PathVariable UUID assistantId, @Valid @RequestBody UpdateAssistantRequest request) {
        return assistants.update(currentUser.id(), assistantId, request);
    }

    @DeleteMapping("/{assistantId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteAssistant(@PathVariable UUID assistantId) {
        assistants.delete(currentUser.id(), assistantId);
    }
}
