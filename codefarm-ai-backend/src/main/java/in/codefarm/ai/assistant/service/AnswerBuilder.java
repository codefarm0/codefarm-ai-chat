package in.codefarm.ai.assistant.service;

import in.codefarm.ai.conversation.ContentPart;
import java.util.ArrayList;
import java.util.List;

/** Joins deltas into message parts, the same way the web app's reducer does. */
class AnswerBuilder {

    private final List<ContentPart> finished = new ArrayList<>();
    private final List<ContentPart.Citation> citations = new ArrayList<>();
    private final StringBuilder current = new StringBuilder();
    private boolean reasoning;

    void addText(String text) {
        add(text, false);
    }

    void addReasoning(String text) {
        add(text, true);
    }

    /** After the text before it, which it ends. */
    void addToolCall(ContentPart.ToolCall call) {
        List<ContentPart> soFar = parts();
        finished.clear();
        finished.addAll(soFar);
        finished.add(call);
        current.setLength(0);
    }

    void updateToolCall(java.util.UUID executionId, java.util.function.UnaryOperator<ContentPart.ToolCall> change) {
        finished.replaceAll(p -> p instanceof ContentPart.ToolCall t && t.executionId().equals(executionId) ? change.apply(t) : p);
    }

    void addCitation(ContentPart.Citation citation) {
        citations.add(citation);
    }

    /** The answer without its reasoning, as citations are looked for in it. */
    String text() {
        return ContentPart.plainText(parts());
    }

    /** Citations come last, after the text that cites them. */
    List<ContentPart> content() {
        List<ContentPart> content = parts();
        content.addAll(citations);
        return content;
    }

    /** For the version that is saved, for example without markers that cite nothing. */
    List<ContentPart> content(java.util.function.UnaryOperator<String> changeText) {
        List<ContentPart> content = new ArrayList<>(parts().stream()
                .map(p -> p instanceof ContentPart.Text(String text) ? new ContentPart.Text(changeText.apply(text)) : p)
                .toList());
        content.addAll(citations);
        return content;
    }

    private List<ContentPart> parts() {
        List<ContentPart> content = new ArrayList<>(finished);
        if (!current.isEmpty()) {
            content.add(reasoning ? new ContentPart.Reasoning(current.toString()) : new ContentPart.Text(current.toString()));
        }
        return content;
    }

    private void add(String text, boolean isReasoning) {
        if (isReasoning != reasoning) {
            List<ContentPart> soFar = parts();
            finished.clear();
            finished.addAll(soFar);
            current.setLength(0);
            reasoning = isReasoning;
        }
        current.append(text);
    }
}
