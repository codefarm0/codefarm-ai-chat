package in.codefarm.ai.health.dto;

public record ComponentHealth(ComponentStatus status, String detail) {

    public static ComponentHealth up(String detail) {
        return new ComponentHealth(ComponentStatus.UP, detail);
    }

    public static ComponentHealth down(String detail) {
        return new ComponentHealth(ComponentStatus.DOWN, detail);
    }

    boolean isUp() {
        return status == ComponentStatus.UP;
    }
}
