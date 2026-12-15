package in.codefarm.ai.llm.repository;

import in.codefarm.ai.llm.entity.ModelEntity;
import java.util.List;
import org.springframework.data.repository.Repository;

public interface ModelRepository extends Repository<ModelEntity, String> {

    List<ModelEntity> findByEnabledTrueOrderBySortOrder();
}
