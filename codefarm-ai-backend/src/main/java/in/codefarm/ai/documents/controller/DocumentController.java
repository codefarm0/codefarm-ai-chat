package in.codefarm.ai.documents.controller;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.documents.dto.DocumentResponse;
import in.codefarm.ai.documents.dto.DocumentSearchResponse;
import in.codefarm.ai.documents.service.DocumentSearch;
import in.codefarm.ai.documents.service.DocumentService;
import in.codefarm.ai.identity.CurrentUser;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/documents")
class DocumentController {

    private final DocumentService documents;
    private final DocumentSearch search;
    private final CurrentUser currentUser;

    DocumentController(DocumentService documents, DocumentSearch search, CurrentUser currentUser) {
        this.documents = documents;
        this.search = search;
        this.currentUser = currentUser;
    }

    @GetMapping
    List<DocumentResponse> listDocuments(@RequestParam(required = false) UUID projectId) {
        // No project exists before Milestone 7, so none has files.
        return projectId == null ? documents.list(currentUser.id()) : List.of();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    DocumentResponse uploadDocument(
            @RequestParam(required = false) MultipartFile file,
            @RequestParam(required = false) UUID projectId,
            @RequestParam(defaultValue = "false") boolean forChat) throws IOException {
        if (forChat) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Chats can't use files yet. You can add this one on the Documents page.");
        }
        if (projectId != null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Projects can't use files yet. You can add this one on the Documents page.");
        }
        if (file == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Choose a file to upload.");
        }
        return documents.upload(currentUser.id(), file.getOriginalFilename(), file.getBytes());
    }

    @GetMapping("/search")
    DocumentSearchResponse searchDocuments(@RequestParam String q, @RequestParam(defaultValue = "8") int limit) {
        return search.search(currentUser.id(), q, limit);
    }

    @GetMapping("/{documentId}")
    DocumentResponse getDocument(@PathVariable UUID documentId) {
        return documents.get(currentUser.id(), documentId);
    }

    @DeleteMapping("/{documentId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteDocument(@PathVariable UUID documentId) {
        documents.delete(currentUser.id(), documentId);
    }

    @PostMapping("/{documentId}/reprocess")
    @ResponseStatus(HttpStatus.ACCEPTED)
    DocumentResponse reprocessDocument(@PathVariable UUID documentId) {
        return documents.reprocess(currentUser.id(), documentId);
    }
}
