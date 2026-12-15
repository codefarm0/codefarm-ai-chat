package in.codefarm.ai.assistant.service;

import in.codefarm.ai.conversation.ContentPart;
import java.util.ArrayList;
import java.util.List;

/** Joins deltas into message parts, the same way the web app's reducer does. */
class AnswerBuilder {

    private final List<ContentPart> finished = new ArrayList<>();
    private final StringBuilder current = new StringBuilder();
    private boolean reasoning;

    void addText(String text) {
        add(text, false);
    }

    void addReasoning(String text) {
        add(text, true);
    }

    List<ContentPart> content() {
        List<ContentPart> content = new ArrayList<>(finished);
        if (!current.isEmpty()) {
            content.add(reasoning ? new ContentPart.Reasoning(current.toString()) : new ContentPart.Text(current.toString()));
        }
        return content;
    }

    private void add(String text, boolean isReasoning) {
        if (isReasoning != reasoning) {
            List<ContentPart> soFar = content();
            finished.clear();
            finished.addAll(soFar);
            current.setLength(0);
            reasoning = isReasoning;
        }
        current.append(text);
    }
}
