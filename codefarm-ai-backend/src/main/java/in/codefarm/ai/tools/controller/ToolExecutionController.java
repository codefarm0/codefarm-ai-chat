package in.codefarm.ai.tools.controller;

import in.codefarm.ai.identity.CurrentUser;
import in.codefarm.ai.tools.dto.ApproveToolRequest;
import in.codefarm.ai.tools.service.ToolService;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/tool-executions/{executionId}")
class ToolExecutionController {

    private final ToolService tools;
    private final CurrentUser currentUser;

    ToolExecutionController(ToolService tools, CurrentUser currentUser) {
        this.tools = tools;
        this.currentUser = currentUser;
    }

    @PostMapping("/approve")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void approveToolExecution(@PathVariable UUID executionId, @RequestBody(required = false) ApproveToolRequest request) {
        tools.approve(currentUser.id(), executionId, request == null ? null : request.arguments());
    }

    @PostMapping("/reject")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void rejectToolExecution(@PathVariable UUID executionId) {
        tools.reject(currentUser.id(), executionId);
    }
}
