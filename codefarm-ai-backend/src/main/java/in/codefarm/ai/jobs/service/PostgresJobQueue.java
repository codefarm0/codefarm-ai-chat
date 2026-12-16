package in.codefarm.ai.jobs.service;

import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.jobs.repository.JobRepository;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
class PostgresJobQueue implements JobQueue {

    private final JobRepository jobs;

    PostgresJobQueue(JobRepository jobs) {
        this.jobs = jobs;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void enqueue(String type, Map<String, String> payload, String dedupeKey) {
        jobs.insert(type, payload, dedupeKey);
    }
}
