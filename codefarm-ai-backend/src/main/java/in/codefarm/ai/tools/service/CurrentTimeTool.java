package in.codefarm.ai.tools.service;

import in.codefarm.ai.tools.ToolContext;
import java.time.Clock;
import java.time.DateTimeException;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.Duration;
import java.util.Locale;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/** A model knows nothing about now. The server runs on the user's computer, so its zone is theirs. */
@Component
class CurrentTimeTool implements AssistantTool {

    private static final DateTimeFormatter FORMAT = DateTimeFormatter.ofPattern("EEEE d MMMM uuuu, HH:mm, 'UTC'xxx", Locale.ENGLISH);

    private static final ToolDefinition DEFINITION = new ToolDefinition(
            "current_time",
            "Gives the current date and time, in the user's time zone or in another one.",
            """
            {"type":"object","additionalProperties":false,
             "properties":{"timeZone":{"type":"string","maxLength":64,"description":"An IANA time zone such as Asia/Tokyo. Leave it out for the user's own."}}}""",
            null, Duration.ofSeconds(1), 200);

    private final Clock clock;

    CurrentTimeTool() {
        this(Clock.systemDefaultZone());
    }

    CurrentTimeTool(Clock clock) {
        this.clock = clock;
    }

    @Override
    public ToolDefinition definition() {
        return DEFINITION;
    }

    @Override
    public ToolResult execute(JsonNode arguments, ToolContext context) {
        ZoneId zone = clock.getZone();
        String asked = arguments.path("timeZone").asString("").strip();
        if (!asked.isEmpty()) {
            try {
                zone = ZoneId.of(asked);
            } catch (DateTimeException e) {
                throw new ToolFailure("\"" + asked + "\" isn't a time zone. Use a name such as Europe/Berlin.");
            }
        }
        ZonedDateTime now = ZonedDateTime.now(clock).withZoneSameInstant(zone);
        String text = now.format(FORMAT) + " (" + zone.getId() + ")";
        return ToolResult.text(text, now.format(DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH)) + " " + zone.getId());
    }
}
