package in.codefarm.ai.jobs.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import in.codefarm.ai.jobs.JobHandler;
import in.codefarm.ai.jobs.JobPostponedException;
import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.jobs.entity.JobEntity;
import in.codefarm.ai.jobs.repository.JobRepository;
import in.codefarm.ai.support.PostgresTest;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.support.TransactionOperations;

@PostgresTest
class JobWorkerTest {

    @Autowired JobQueue queue;
    @Autowired JobRepository jobs;
    @Autowired JdbcClient jdbc;
    @Autowired TransactionOperations transaction;

    private final List<String> runs = new ArrayList<>();
    private final List<String> givenUp = new ArrayList<>();
    private final SimpleMeterRegistry metrics = new SimpleMeterRegistry();
    private JobWorker worker;

    @BeforeEach
    void empty() {
        jdbc.sql("DELETE FROM jobs").update();
        worker = workerThat(payload -> runs.add(payload.get("n")));
    }

    private JobWorker workerThat(Consumer<Map<String, String>> work) {
        return new JobWorker(jobs, List.of(new JobHandler() {
            @Override
            public String type() {
                return "test";
            }

            @Override
            public void run(Map<String, String> payload) {
                work.accept(payload);
            }

            @Override
            public void giveUp(Map<String, String> payload) {
                givenUp.add(payload.get("n"));
            }
        }), metrics);
    }

    private void enqueue(String n) {
        transaction.executeWithoutResult(tx -> queue.enqueue("test", Map.of("n", n), n));
    }

    private Map<String, Object> onlyJob() {
        return jdbc.sql("SELECT *, extract(epoch FROM run_after - now())::int AS wait FROM jobs").query().singleRow();
    }

    private void makeDue() {
        jdbc.sql("UPDATE jobs SET run_after = now()").update();
    }

    @Test
    void jobsRunInOrder_andAreGoneAfterwards() {
        enqueue("1");
        enqueue("2");
        enqueue("1");
        while (worker.runNext()) {}
        assertThat(runs).containsExactly("1", "2");
        assertThat(jdbc.sql("SELECT count(*) FROM jobs").query(Long.class).single()).isZero();
        assertThat(metrics.timer("codefarm.jobs", "type", "test", "outcome", "done").count()).isEqualTo(2);
    }

    @Test
    void aJobExistsOnlyIfItsTransactionWasSaved() {
        transaction.executeWithoutResult(tx -> {
            queue.enqueue("test", Map.of(), "x");
            tx.setRollbackOnly();
        });
        assertThat(worker.runNext()).isFalse();
        assertThatThrownBy(() -> queue.enqueue("test", Map.of(), "x")).isInstanceOf(IllegalTransactionStateException.class);
    }

    @Test
    void aFailedJobIsTriedAgainLater_andInTheEndStays() {
        worker = workerThat(payload -> {
            throw new IllegalStateException("broken");
        });
        enqueue("1");
        assertThat(worker.runNext()).isTrue();
        assertThat(onlyJob()).containsEntry("status", "QUEUED").containsEntry("attempts", 1);
        assertThat((Integer) onlyJob().get("wait")).isBetween(8, 10);
        assertThat(worker.runNext()).as("not due yet").isFalse();
        for (int i = 0; i < 4; i++) {
            makeDue();
            worker.runNext();
        }
        assertThat(onlyJob()).containsEntry("status", "FAILED").containsEntry("attempts", 5);
        assertThat(onlyJob().get("last_error").toString()).contains("broken");
        makeDue();
        assertThat(worker.runNext()).isFalse();

        // A failed job doesn't stand in the way of a new one.
        enqueue("1");
        assertThat(worker.runNext()).isTrue();
    }

    @Test
    void postponingIsNotAFailure() {
        worker = workerThat(payload -> {
            throw new JobPostponedException("busy");
        });
        enqueue("1");
        for (int i = 0; i < 10; i++) {
            makeDue();
            assertThat(worker.runNext()).isTrue();
        }
        assertThat(onlyJob()).containsEntry("status", "QUEUED").containsEntry("attempts", 0);
    }

    @Test
    void aJobLeftByACrashIsRunAgain_butNotBeforeItsLeaseEnds() {
        enqueue("1");
        jobs.claim(JobWorker.LEASE);
        assertThat(worker.runNext()).isFalse();
        jdbc.sql("UPDATE jobs SET locked_at = now() - interval '6 minutes'").update();
        assertThat(worker.runNext()).isTrue();
        assertThat(runs).containsExactly("1");
    }

    @Test
    void aJobThatCrashesTheServerEachTimeIsGivenUp() {
        enqueue("1");
        jdbc.sql("UPDATE jobs SET status = 'RUNNING', attempts = 5, locked_at = now() - interval '6 minutes'").update();
        assertThat(worker.runNext()).isFalse();
        assertThat(onlyJob()).containsEntry("status", "FAILED");
        worker.runNext();
        assertThat(givenUp).as("told once").containsExactly("1");
    }

    @Test
    void aWorkerThatLostItsLeaseChangesNothing() {
        enqueue("1");
        JobEntity slow = jobs.claim(JobWorker.LEASE).orElseThrow();
        jdbc.sql("UPDATE jobs SET locked_at = now() - interval '6 minutes'").update();
        JobEntity second = jobs.claim(JobWorker.LEASE).orElseThrow();
        assertThat(second.id()).isEqualTo(slow.id());
        jobs.delete(slow);
        jobs.fail(slow, "late");
        jobs.retry(slow, Duration.ZERO, "late");
        assertThat(onlyJob()).containsEntry("status", "RUNNING").containsEntry("attempts", 2);
    }

    @Test
    void workersNeverShareAJob() throws Exception {
        for (int i = 0; i < 20; i++) {
            enqueue("" + i);
        }
        try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
            List<Callable<Optional<JobEntity>>> claims = new ArrayList<>();
            for (int i = 0; i < 20; i++) {
                claims.add(() -> jobs.claim(JobWorker.LEASE));
            }
            List<Object> ids = new ArrayList<>();
            for (var claim : threads.invokeAll(claims)) {
                claim.get().ifPresent(job -> ids.add(job.id()));
            }
            assertThat(ids).doesNotHaveDuplicates();
            while (worker.runNext()) {}
            assertThat(ids.size() + runs.size()).isEqualTo(20);
        }
    }

    @Test
    void anUnknownTypeIsAFailure_notACrash() {
        transaction.executeWithoutResult(tx -> queue.enqueue("from_the_future", Map.of(), "1"));
        assertThat(worker.runNext()).isTrue();
        assertThat(onlyJob().get("last_error").toString()).contains("from_the_future");
    }
}
