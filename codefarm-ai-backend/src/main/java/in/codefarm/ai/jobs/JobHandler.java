package in.codefarm.ai.jobs;

import java.util.Map;

/** Does one type of job. May run twice for the same job, if the server stops at the wrong moment. */
public interface JobHandler {

    String type();

    /** An exception means that the job is tried again later. */
    void run(Map<String, String> payload);

    /** Called once the last attempt has failed, for handlers that have told somebody to wait. */
    default void giveUp(Map<String, String> payload) {}
}
