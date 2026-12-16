package in.codefarm.ai.llm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

class InferenceSchedulerTest {

    private final InferenceScheduler scheduler = new InferenceScheduler();

    private static CompletableFuture<Boolean> await(InferenceScheduler.Ticket ticket, Cancellation cancellation, List<Integer> moves) {
        CompletableFuture<Boolean> turn = new CompletableFuture<>();
        Thread.startVirtualThread(() -> {
            try {
                turn.complete(ticket.awaitTurn(cancellation, moves::add));
            } catch (Exception e) {
                turn.completeExceptionally(e);
            }
        });
        return turn;
    }

    @Test
    void answersTakeTurnsInOrder() throws Exception {
        var first = scheduler.join();
        var second = scheduler.join();
        var third = scheduler.join();
        assertThat(List.of(first.ahead(), second.ahead(), third.ahead())).containsExactly(0, 1, 2);
        assertThat(first.awaitTurn(new Cancellation(), n -> {})).isTrue();

        List<Integer> moves = new CopyOnWriteArrayList<>();
        var turn = await(third, new Cancellation(), moves);
        Thread.sleep(50);
        first.close();
        Thread.sleep(50);
        assertThat(turn).isNotDone();
        assertThat(moves).containsExactly(1);
        second.close();
        assertThat(turn.get(5, TimeUnit.SECONDS)).isTrue();
    }

    @Test
    void aFullLineRefuses_untilSomebodyLeaves() {
        List<InferenceScheduler.Ticket> tickets = new ArrayList<>();
        for (int i = 0; i < 1 + InferenceScheduler.MAX_WAITING; i++) {
            tickets.add(scheduler.join());
        }
        assertThatThrownBy(scheduler::join)
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.MODEL_BUSY));
        tickets.get(2).close();
        assertThat(scheduler.join().ahead()).isEqualTo(4);
    }

    @Test
    void backgroundWorkRunsOnlyWhenIdle_andGivesWayToAnAnswer() {
        assertThat(scheduler.runIfIdle(cancellation -> {
            assertThat(scheduler.runIfIdle(second -> {})).as("two at once").isFalse();
        })).isTrue();

        List<InferenceScheduler.Ticket> answer = new ArrayList<>();
        assertThat(scheduler.runIfIdle(cancellation -> {
            answer.add(scheduler.join());
            assertThat(cancellation.isCancelled()).isTrue();
            assertThat(answer.getFirst().ahead()).isZero();
        })).isFalse();

        assertThat(scheduler.runIfIdle(cancellation -> {
            throw new AssertionError("an answer is running");
        })).isFalse();
        answer.getFirst().close();
        assertThat(scheduler.runIfIdle(cancellation -> {})).isTrue();
        scheduler.stopBackgroundWork();
        assertThat(scheduler.runIfIdle(cancellation -> {})).isFalse();
    }

    @Test
    void waitingCanBeCancelled() throws Exception {
        scheduler.join();
        var waiting = scheduler.join();
        Cancellation cancellation = new Cancellation();
        var turn = await(waiting, cancellation, new ArrayList<>());
        Thread.sleep(50);
        cancellation.cancel();
        assertThat(turn.get(5, TimeUnit.SECONDS)).isFalse();
    }
}
