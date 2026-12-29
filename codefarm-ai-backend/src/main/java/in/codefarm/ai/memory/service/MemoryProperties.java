package in.codefarm.ai.memory.service;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * @param minSimilarity how close a memory must be to the request to be used. Measured with
 *     nomic-embed-text in {@code pnpm eval:memory}: lower finds more, and adds memories that don't belong.
 * @param suggestions whether a job suggests memories after a chat
 */
@ConfigurationProperties("codefarm.memory")
public record MemoryProperties(@DefaultValue("0.55") double minSimilarity, @DefaultValue("true") boolean suggestions) {}
