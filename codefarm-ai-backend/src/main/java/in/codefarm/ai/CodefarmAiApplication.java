package in.codefarm.ai;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;

/** Accounts are our own, so Spring Boot's default user with a generated password is switched off. */
@SpringBootApplication(exclude = UserDetailsServiceAutoConfiguration.class)
@ConfigurationPropertiesScan
public class CodefarmAiApplication {

    public static void main(String[] args) {
        SpringApplication.run(CodefarmAiApplication.class, args);
    }
}
