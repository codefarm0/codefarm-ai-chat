package in.codefarm.ai.projects.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.projects.Projects;
import in.codefarm.ai.projects.dto.CreateProjectRequest;
import in.codefarm.ai.projects.dto.ProjectResponse;
import in.codefarm.ai.projects.dto.UpdateProjectRequest;
import in.codefarm.ai.projects.entity.ProjectEntity;
import in.codefarm.ai.projects.repository.ProjectRepository;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class ProjectService implements Projects {

    private final ProjectRepository projects;

    ProjectService(ProjectRepository projects) {
        this.projects = projects;
    }

    public List<ProjectResponse> list(UUID userId) {
        return projects.findAll(userId).stream().map(ProjectService::toResponse).toList();
    }

    public ProjectResponse get(UUID userId, UUID id) {
        return projects.find(userId, id).map(ProjectService::toResponse).orElseThrow(ProjectService::notFound);
    }

    public ProjectResponse create(UUID userId, CreateProjectRequest request) {
        return toResponse(projects.insert(userId, request.name().strip(), clean(request.instructions())));
    }

    public ProjectResponse update(UUID userId, UUID id, UpdateProjectRequest request) {
        if (request.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Nothing to change.");
        }
        String name = request.name() == null ? null : request.name().strip();
        String instructions = request.instructions() == null ? null : clean(request.instructions());
        return projects.update(userId, id, name, instructions).map(ProjectService::toResponse).orElseThrow(ProjectService::notFound);
    }

    public void delete(UUID userId, UUID id) {
        if (!projects.delete(userId, id)) {
            throw notFound();
        }
    }

    @Override
    public void requireOwn(UUID userId, UUID projectId) {
        if (projects.find(userId, projectId).isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "That project doesn't exist.");
        }
    }

    @Override
    public String instructions(UUID userId, UUID projectId) {
        return projects.find(userId, projectId).map(ProjectEntity::instructions).orElse("");
    }

    private static String clean(String instructions) {
        return instructions == null ? "" : instructions.strip();
    }

    private static ApiException notFound() {
        return new ApiException(ErrorCode.NOT_FOUND, "This project doesn't exist.");
    }

    private static ProjectResponse toResponse(ProjectEntity p) {
        return new ProjectResponse(p.id(), p.name(), p.instructions(), p.createdAt(), p.updatedAt());
    }
}
