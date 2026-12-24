package in.codefarm.ai.tools.service;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * @param approvalTimeout how long a tool waits for the user's approval
 */
@ConfigurationProperties("codefarm.tools")
record ToolProperties(@DefaultValue("5m") Duration approvalTimeout) {}
