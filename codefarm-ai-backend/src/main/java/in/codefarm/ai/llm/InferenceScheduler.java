package in.codefarm.ai.llm;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import java.util.ArrayList;
import java.util.List;
import java.util.function.IntConsumer;
import org.springframework.stereotype.Component;

/**
 * One answer at a time: two at once on one GPU would both be slow. The rest wait in order, and
 * when the line is full, new ones are refused straight away instead of waiting for minutes.
 */
@Component
public class InferenceScheduler {

    static final int MAX_WAITING = 4;

    /** The first one is running. */
    private final List<Ticket> line = new ArrayList<>();

    /** Takes a place in the line. The caller must close the ticket, whatever happens. */
    public synchronized Ticket join() {
        if (line.size() > MAX_WAITING) {
            throw new ApiException(ErrorCode.MODEL_BUSY,
                    "The model is busy with other answers, so nothing was sent. Try again in a moment.");
        }
        Ticket ticket = new Ticket();
        line.add(ticket);
        return ticket;
    }

    public final class Ticket implements AutoCloseable {

        private Ticket() {}

        /** How many answers come first. */
        public int ahead() {
            synchronized (InferenceScheduler.this) {
                return line.indexOf(this);
            }
        }

        /**
         * Waits until it is this answer's turn.
         *
         * @param onMove called with the new number of answers ahead, each time it changes
         * @return false if it was cancelled while waiting
         */
        public boolean awaitTurn(Cancellation cancellation, IntConsumer onMove) throws InterruptedException {
            cancellation.onCancel(this::wakeUp);
            int known = ahead();
            while (true) {
                int now;
                synchronized (InferenceScheduler.this) {
                    while (line.indexOf(this) == known && known > 0 && !cancellation.isCancelled()) {
                        InferenceScheduler.this.wait();
                    }
                    now = line.indexOf(this);
                }
                if (cancellation.isCancelled()) {
                    return false;
                }
                if (now == 0) {
                    return true;
                }
                known = now;
                onMove.accept(now);
            }
        }

        @Override
        public void close() {
            synchronized (InferenceScheduler.this) {
                line.remove(this);
                InferenceScheduler.this.notifyAll();
            }
        }

        private void wakeUp() {
            synchronized (InferenceScheduler.this) {
                InferenceScheduler.this.notifyAll();
            }
        }
    }
}
