package in.codefarm.ai.jobs.service;

import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** Off in most tests, which run jobs themselves. */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnBooleanProperty(name = "codefarm.jobs.enabled", matchIfMissing = true)
class JobSchedule {

    private final JobWorker worker;

    JobSchedule(JobWorker worker) {
        this.worker = worker;
    }

    @Scheduled(fixedDelayString = "1s")
    void runAllDue() {
        while (!Thread.currentThread().isInterrupted() && worker.runNext()) {
            // The work is in the condition.
        }
    }
}
