package in.codefarm.ai.documents.dto;

import in.codefarm.ai.documents.Passage;
import java.util.List;

public record DocumentSearchResponse(List<Passage> items, boolean byMeaning) {}
