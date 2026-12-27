package io.altacod.publisher.channel.publish;

import com.fasterxml.jackson.databind.JsonNode;
import io.altacod.publisher.config.OutboundRestClientConfig;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.util.Map;
import java.util.List;
import java.util.stream.StreamSupport;

@Component
public class MaxChannelClient {
    private final RestClient http;

    public MaxChannelClient(@Qualifier(OutboundRestClientConfig.MAX_REST_CLIENT) RestClient http) {
        this.http = http;
    }

    public Destination check(JsonNode config) {
        var target = target(config);
        var bot = read(target, "/me", "токен бота");
        var chat = read(target, "/chats/{id}", "чат или канал", target.chatId());
        var membership = read(target, "/chats/{id}/members/me", "членство бота", target.chatId());
        if ("channel".equalsIgnoreCase(chat.path("type").asText()) && !membership.path("is_owner").asBoolean()) {
            var permissions = membership.path("permissions");
            if (!permissions.isArray() || StreamSupport.stream(permissions.spliterator(), false)
                    .map(JsonNode::asText).noneMatch(p -> p.equals("write") || p.equals("post_edit_delete_message"))) {
                throw new SetupException("Назначьте бота администратором канала МАКС с правом публикации постов (write).");
            }
        }
        return new Destination(bot.path("name").asText(""), chat.path("title").asText(""), Long.toString(target.chatId()));
    }

    Message send(JsonNode config, String text, List<String> imageUrls) {
        var target = target(config);
        var attachments = imageUrls.stream()
                .map(url -> Map.of("type", "image", "payload", Map.of("url", url)))
                .toList();
        Map<String, ?> body = attachments.isEmpty()
                ? Map.of("text", text)
                : Map.of("text", text, "attachments", attachments);
        JsonNode result;
        try {
            result = http.post()
                    .uri(builder -> builder.path("/messages").queryParam("chat_id", target.chatId()).build())
                    .header("Authorization", target.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve().body(JsonNode.class);
        } catch (RestClientResponseException failure) {
            if (failure.getStatusCode().value() == 404) {
                check(config);
            }
            throw apiFailure(failure, "отправка поста");
        }
        var message = result == null ? null : result.path("message");
        if (message == null || !message.isObject()) {
            throw new IllegalStateException("МАКС не вернул подтверждение отправки.");
        }
        return new Message(message.path("body").path("mid").asText(null), message.path("url").asText(null));
    }

    private JsonNode read(Target target, String path, String step, Object... parameters) {
        try {
            JsonNode data = http.get().uri(path, parameters).header("Authorization", target.token())
                    .retrieve().body(JsonNode.class);
            if (data == null || !data.isObject()) {
                throw new IllegalStateException("МАКС вернул пустой или неизвестный ответ при проверке: " + step);
            }
            return data;
        } catch (RestClientResponseException failure) {
            throw apiFailure(failure, step);
        }
    }

    static String normalizeToken(String value) {
        return value.trim().replaceFirst("(?i)^bearer\\s+", "").trim();
    }

    private static Target target(JsonNode config) {
        String token = normalizeToken(config.path("accessToken").asText(""));
        if (token.isBlank()) throw new SetupException("Сохраните токен бота МАКС.");
        try {
            long id = Long.parseLong(config.path("chatId").asText("").trim());
            if (id == 0) throw new NumberFormatException();
            return new Target(token, id);
        } catch (NumberFormatException failure) {
            throw new SetupException("Укажите числовой Chat ID из события МАКС, включая знак минус, если он есть.");
        }
    }

    private static RuntimeException apiFailure(RestClientResponseException failure, String step) {
        int status = failure.getStatusCode().value();
        String prefix = "МАКС, " + step + " (HTTP " + status + "). ";
        return switch (status) {
            case 401 -> new SetupException(prefix + "Проверьте токен нужного бота в кабинете МАКС.");
            case 403 -> new SetupException(prefix + "Проверьте членство бота и право на публикацию.");
            case 404 -> new SetupException(prefix + "Проверьте Chat ID из события МАКС и добавьте этого бота в нужный чат или канал.");
            default -> new IllegalStateException(prefix + "API не выполнил запрос.");
        };
    }

    private record Target(String token, long chatId) {}
    public record Destination(String botName, String chatTitle, String chatId) {}
    record Message(String id, String url) {}

    public static class SetupException extends RuntimeException {
        SetupException(String message) {
            super(message);
        }
    }
}
