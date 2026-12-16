package in.codefarm.ai.jobs;

/** Nothing went wrong, but now is a bad time. Doesn't count as an attempt. */
public class JobPostponedException extends RuntimeException {

    public JobPostponedException(String message) {
        super(message);
    }
}
