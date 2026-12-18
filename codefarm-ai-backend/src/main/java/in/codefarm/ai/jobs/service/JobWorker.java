package in.codefarm.ai.jobs.service;

import in.codefarm.ai.jobs.JobHandler;
import in.codefarm.ai.jobs.JobPostponedException;
import in.codefarm.ai.jobs.entity.JobEntity;
import in.codefarm.ai.jobs.repository.JobRepository;
import io.micrometer.core.instrument.MeterRegistry;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/** Runs one job after the other. Whatever a job does, the worker goes on. */
@Service
public class JobWorker {

    /** Longer than any job takes. Only a crash leaves a job locked for this long. */
    static final Duration LEASE = Duration.ofMinutes(5);

    private static final int MAX_ERROR_LENGTH = 500;
    private static final Logger log = LoggerFactory.getLogger(JobWorker.class);

    private final JobRepository jobs;
    private final Map<String, JobHandler> handlers;
    private final MeterRegistry metrics;

    JobWorker(JobRepository jobs, List<JobHandler> handlers, MeterRegistry metrics) {
        this.jobs = jobs;
        this.handlers = handlers.stream().collect(Collectors.toMap(JobHandler::type, Function.identity()));
        this.metrics = metrics;
    }

    /** Returns false if no job is due. */
    public boolean runNext() {
        jobs.failAbandoned(LEASE).forEach(this::giveUp);
        Optional<JobEntity> due = jobs.claim(LEASE);
        due.ifPresent(this::run);
        return due.isPresent();
    }

    private void run(JobEntity job) {
        long start = System.nanoTime();
        String outcome = attempt(job);
        Duration took = Duration.ofNanos(System.nanoTime() - start);
        metrics.timer("codefarm.jobs", "type", job.type(), "outcome", outcome).record(took);
        log.info("Job {} {} {} after {} ms, attempt {}", job.type(), job.id(), outcome, took.toMillis(), job.attempts());
    }

    private String attempt(JobEntity job) {
        try {
            JobHandler handler = handlers.get(job.type());
            if (handler == null) {
                throw new IllegalStateException("Nothing handles " + job.type());
            }
            handler.run(job.payload());
            jobs.delete(job);
            return "done";
        } catch (JobPostponedException e) {
            jobs.postpone(job, e.delay());
            return "postponed";
        } catch (Exception e) {
            String error = shorten(e.toString());
            if (job.isLastAttempt()) {
                log.error("Job {} {} failed for good", job.type(), job.id(), e);
                jobs.fail(job, error);
                giveUp(job);
                return "failed";
            }
            log.warn("Job {} {} failed and will be tried again: {}", job.type(), job.id(), error);
            jobs.retry(job, backoff(job.attempts()), error);
            return "retried";
        }
    }

    private void giveUp(JobEntity job) {
        JobHandler handler = handlers.get(job.type());
        if (handler == null) {
            return;
        }
        try {
            handler.giveUp(job.payload());
        } catch (Exception e) {
            log.error("Job {} {} could not be given up", job.type(), job.id(), e);
        }
    }

    /** 10 seconds, then 40, 90 and 160. */
    static Duration backoff(int attempts) {
        return Duration.ofSeconds(10L * attempts * attempts);
    }

    private static String shorten(String error) {
        return error.length() <= MAX_ERROR_LENGTH ? error : error.substring(0, MAX_ERROR_LENGTH);
    }
}
