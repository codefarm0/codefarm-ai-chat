package in.codefarm.ai.tools.controller;

import in.codefarm.ai.tools.dto.ToolInfo;
import in.codefarm.ai.tools.service.ToolService;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/tools")
class ToolController {

    private final ToolService tools;

    ToolController(ToolService tools) {
        this.tools = tools;
    }

    @GetMapping
    List<ToolInfo> list() {
        return tools.catalog();
    }
}
