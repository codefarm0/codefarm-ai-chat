package in.codefarm.ai.projects.controller;

import in.codefarm.ai.identity.CurrentUser;
import in.codefarm.ai.projects.dto.CreateProjectRequest;
import in.codefarm.ai.projects.dto.ProjectResponse;
import in.codefarm.ai.projects.dto.UpdateProjectRequest;
import in.codefarm.ai.projects.service.ProjectService;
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
@RequestMapping("/api/v1/projects")
class ProjectController {

    private final ProjectService projects;
    private final CurrentUser currentUser;

    ProjectController(ProjectService projects, CurrentUser currentUser) {
        this.projects = projects;
        this.currentUser = currentUser;
    }

    @GetMapping
    List<ProjectResponse> listProjects() {
        return projects.list(currentUser.id());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ProjectResponse createProject(@Valid @RequestBody CreateProjectRequest request) {
        return projects.create(currentUser.id(), request);
    }

    @GetMapping("/{projectId}")
    ProjectResponse getProject(@PathVariable UUID projectId) {
        return projects.get(currentUser.id(), projectId);
    }

    @PatchMapping("/{projectId}")
    ProjectResponse updateProject(@PathVariable UUID projectId, @Valid @RequestBody UpdateProjectRequest request) {
        return projects.update(currentUser.id(), projectId, request);
    }

    @DeleteMapping("/{projectId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteProject(@PathVariable UUID projectId) {
        projects.delete(currentUser.id(), projectId);
    }
}
