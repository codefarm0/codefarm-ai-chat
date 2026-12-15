package in.codefarm.ai.assistant.service;

import java.util.Map;
import org.springframework.context.ApplicationContext;
import org.springframework.test.util.ReflectionTestUtils;

/** Does to the running application what a restart would: the streams are gone, and recovery runs. */
public final class GenerationRecoveryTrigger {

    private GenerationRecoveryTrigger() {}

    public static void shutDown(ApplicationContext context) throws InterruptedException {
        context.getBean(GenerationRunner.class).stopAll();
    }

    public static void restart(ApplicationContext context) {
        Map<?, ?> streams = (Map<?, ?>) ReflectionTestUtils.getField(context.getBean(GenerationStreams.class), "streams");
        streams.clear();
        context.getBean(GenerationRecovery.class).afterSingletonsInstantiated();
    }
}
