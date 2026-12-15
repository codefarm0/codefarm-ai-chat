package in.codefarm.ai;

import in.codefarm.ai.support.PostgresConfiguration;
import org.springframework.boot.SpringApplication;

/** {@code ./gradlew bootTestRun}: the application with an empty Postgres of its own. Used by {@code pnpm e2e:real}. */
public class TestCodefarmAiApplication {

    public static void main(String[] args) {
        SpringApplication.from(CodefarmAiApplication::main).with(PostgresConfiguration.class).run(args);
    }
}
