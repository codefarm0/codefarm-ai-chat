package in.codefarm.ai.llm.entity;

import java.util.List;
import org.springframework.data.annotation.Id;
import org.springframework.data.relational.core.mapping.Column;
import org.springframework.data.relational.core.mapping.Table;

@Table("models")
public record ModelEntity(
        @Id String id,
        String displayName,
        String runtimeModel,
        List<String> capabilities,
        int contextWindow,
        int maxOutputTokens,
        String keepAlive,
        @Column("is_default") boolean defaultModel,
        @Column("is_enabled") boolean enabled,
        int sortOrder) {}
