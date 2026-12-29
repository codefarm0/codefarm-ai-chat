package in.codefarm.ai.tools;

import in.codefarm.ai.context.Source;
import java.util.List;

/**
 * What a tool did.
 *
 * @param messageForModel the result, or why it failed, cut to the tool's limit
 * @param summary short, for the user, for example "3 passages"
 * @param results for display
 * @param sources passages the answer may cite, numbered from {@link ToolContext#nextMarker()}
 * @param outsideText whether the result is text from outside: a web page or another program
 */
public record ToolOutcome(Status status, String messageForModel, String summary, List<ToolResultItem> results, List<Source> sources,
        int durationMs, boolean outsideText) {

    public enum Status {
        SUCCEEDED,
        FAILED,
        CANCELLED
    }
}
