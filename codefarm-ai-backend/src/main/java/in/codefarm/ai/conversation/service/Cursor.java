package in.codefarm.ai.conversation.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.entity.ConversationEntity;
import in.codefarm.ai.conversation.repository.ConversationListQuery.Position;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Base64;
import java.util.UUID;

/** Marks where a page ended. Encoded, so that clients don't come to depend on what is inside. */
final class Cursor {

    private Cursor() {}

    static String encode(ConversationEntity last) {
        String position = last.updatedAt() + "|" + last.id();
        return Base64.getUrlEncoder().withoutPadding().encodeToString(position.getBytes(StandardCharsets.UTF_8));
    }

    static Position decode(String cursor) {
        try {
            String[] parts = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8).split("\\|", 2);
            return new Position(Instant.parse(parts[0]), UUID.fromString(parts[1]));
        } catch (IllegalArgumentException | DateTimeParseException | ArrayIndexOutOfBoundsException e) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "That page doesn't exist.");
        }
    }
}
