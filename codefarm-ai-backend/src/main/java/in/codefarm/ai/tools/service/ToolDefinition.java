package in.codefarm.ai.tools.service;

import java.time.Duration;

/**
 * @param description for the model: when to use the tool, and when not
 * @param inputSchema JSON schema of the arguments. Kept small, because local models fill in small schemas best.
 * @param approvalReason shown to the user before it runs; null if it runs without asking
 * @param maxResultChars the model gets at most this much of the result
 */
record ToolDefinition(String name, String description, String inputSchema, String approvalReason, Duration timeout, int maxResultChars) {

    boolean needsApproval() {
        return approvalReason != null;
    }
}
