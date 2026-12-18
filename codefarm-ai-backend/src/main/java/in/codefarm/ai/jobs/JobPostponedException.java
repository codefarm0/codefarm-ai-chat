package in.codefarm.ai.jobs;

import java.time.Duration;

/** The job couldn't run now, or not to its end. It goes on later, and this doesn't count as a failure. */
public class JobPostponedException extends RuntimeException {

    private static final Duration SOON = Duration.ofSeconds(2);

    private final Duration delay;

    public JobPostponedException(String message) {
        this(message, SOON);
    }

    /** @param delay zero to go on as soon as the jobs that are due already have had their turn */
    public JobPostponedException(String message, Duration delay) {
        super(message);
        this.delay = delay;
    }

    public Duration delay() {
        return delay;
    }
}
