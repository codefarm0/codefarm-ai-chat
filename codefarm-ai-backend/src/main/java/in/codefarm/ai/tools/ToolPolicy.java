package in.codefarm.ai.tools;

import java.util.Set;

/**
 * Which tools an answer may use. The general assistant may use every available tool. An assistant
 * may use only those it lists: the others are never offered, and refused if the model asks anyway.
 *
 * @param allowed null for every tool
 */
public record ToolPolicy(Set<String> allowed) {

    public static final ToolPolicy ALL = new ToolPolicy(null);

    public static ToolPolicy only(Set<String> names) {
        return new ToolPolicy(Set.copyOf(names));
    }

    public boolean allows(String name) {
        return allowed == null || allowed.contains(name);
    }
}
