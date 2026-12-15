package in.codefarm.ai.llm.controller;

import in.codefarm.ai.llm.dto.ModelResponse;
import in.codefarm.ai.llm.service.ModelCatalogService;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/models")
class ModelController {

    private final ModelCatalogService catalog;

    ModelController(ModelCatalogService catalog) {
        this.catalog = catalog;
    }

    @GetMapping
    List<ModelResponse> listModels() {
        return catalog.list();
    }
}
