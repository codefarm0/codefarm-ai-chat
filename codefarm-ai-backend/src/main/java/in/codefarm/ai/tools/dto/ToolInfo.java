package in.codefarm.ai.tools.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/** A tool the server can offer, as in the contract's ToolInfo. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ToolInfo(String name, String title, String description, String source, String server, boolean needsApproval) {}
