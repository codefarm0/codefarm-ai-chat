package in.codefarm.ai.llm.fake;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** @param wordDelay the pause before each word */
@ConfigurationProperties("codefarm.fake-llm")
record FakeLLMProperties(@DefaultValue("40ms") Duration wordDelay) {}
