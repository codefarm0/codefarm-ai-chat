package in.codefarm.ai.documents.service;

import in.codefarm.ai.jobs.JobHandler;
import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.storage.ObjectStorage;
import java.util.Map;
import org.springframework.stereotype.Component;

@Component
class DeleteFileJob implements JobHandler {

    private static final String TYPE = "delete_file";

    private final ObjectStorage storage;

    DeleteFileJob(ObjectStorage storage) {
        this.storage = storage;
    }

    static void enqueue(JobQueue jobs, String key) {
        jobs.enqueue(TYPE, Map.of("key", key), key);
    }

    @Override
    public String type() {
        return TYPE;
    }

    @Override
    public void run(Map<String, String> payload) {
        storage.delete(payload.get("key"));
    }
}
