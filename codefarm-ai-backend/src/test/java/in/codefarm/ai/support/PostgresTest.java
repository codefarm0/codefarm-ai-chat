package in.codefarm.ai.support;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;

/** The whole application on a real Postgres with pgvector, migrated by Flyway. Background jobs run only when a test asks for it. */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@SpringBootTest(properties = "codefarm.jobs.enabled=false")
@AutoConfigureMockMvc
@Import(PostgresConfiguration.class)
public @interface PostgresTest {}
