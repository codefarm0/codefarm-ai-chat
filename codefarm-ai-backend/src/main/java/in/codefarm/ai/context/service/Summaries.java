package in.codefarm.ai.context.service;

import in.codefarm.ai.context.entity.SummaryEntity;
import in.codefarm.ai.conversation.Conversations.HistoryMessage;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

final class Summaries {

    private Summaries() {}

    /**
     * Those that are true for this branch, the one that covers least first. A summary belongs to a
     * branch if the last message it covers is on it, because then all messages above are as well.
     */
    static List<ContextAssembler.Summary> onBranch(List<SummaryEntity> summaries, List<HistoryMessage> branch) {
        List<UUID> ids = branch.stream().map(HistoryMessage::id).toList();
        return summaries.stream()
                .map(s -> new ContextAssembler.Summary(ids.indexOf(s.throughMessageId()) + 1, s.content()))
                .filter(s -> s.covered() > 0)
                .sorted(Comparator.comparingInt(ContextAssembler.Summary::covered))
                .toList();
    }
}
