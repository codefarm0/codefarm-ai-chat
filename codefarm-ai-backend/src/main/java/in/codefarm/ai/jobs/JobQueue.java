package in.codefarm.ai.jobs;

import java.util.Map;

public interface JobQueue {

    /**
     * Saves a job in the caller's transaction, so it exists exactly if the rest was saved too. Does
     * nothing if the same work is waiting already.
     *
     * @param payload ids only, never what users wrote
     */
    void enqueue(String type, Map<String, String> payload, String dedupeKey);
}
