package in.codefarm.ai.memory.controller;

import in.codefarm.ai.identity.CurrentUser;
import in.codefarm.ai.memory.dto.CreateMemoryRequest;
import in.codefarm.ai.memory.dto.MemoryResponse;
import in.codefarm.ai.memory.dto.UpdateMemoryRequest;
import in.codefarm.ai.memory.service.MemoryService;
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
@RequestMapping("/api/v1/memories")
class MemoryController {

    private final MemoryService memories;
    private final CurrentUser currentUser;

    MemoryController(MemoryService memories, CurrentUser currentUser) {
        this.memories = memories;
        this.currentUser = currentUser;
    }

    @GetMapping
    List<MemoryResponse> listMemories() {
        return memories.list(currentUser.id());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    MemoryResponse createMemory(@Valid @RequestBody CreateMemoryRequest request) {
        return memories.create(currentUser.id(), request);
    }

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteAllMemories() {
        memories.deleteAll(currentUser.id());
    }

    @PatchMapping("/{memoryId}")
    MemoryResponse updateMemory(@PathVariable UUID memoryId, @Valid @RequestBody UpdateMemoryRequest request) {
        return memories.update(currentUser.id(), memoryId, request);
    }

    @DeleteMapping("/{memoryId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteMemory(@PathVariable UUID memoryId) {
        memories.delete(currentUser.id(), memoryId);
    }
}
