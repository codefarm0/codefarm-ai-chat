package in.codefarm.ai.context;

import java.util.UUID;

/**
 * A passage the model was given, under the number it may cite.
 *
 * @param locator for example "p. 4" or "Setup > Ports", or null
 */
public record Source(int marker, UUID documentId, String fileName, String locator, String text) {}
