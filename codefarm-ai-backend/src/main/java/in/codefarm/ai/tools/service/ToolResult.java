package in.codefarm.ai.tools.service;

import in.codefarm.ai.context.Source;
import in.codefarm.ai.tools.ToolResultItem;
import java.util.List;

record ToolResult(String forModel, String summary, List<ToolResultItem> results, List<Source> sources) {

    static ToolResult text(String forModel, String summary) {
        return new ToolResult(forModel, summary, List.of(), List.of());
    }
}
