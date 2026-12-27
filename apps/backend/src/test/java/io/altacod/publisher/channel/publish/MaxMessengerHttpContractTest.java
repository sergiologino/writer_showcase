package io.altacod.publisher.channel.publish;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class MaxMessengerHttpContractTest {
    private static final String BASE = "https://platform-api2.max.ru";
    private final RestClient.Builder builder = RestClient.builder().baseUrl(BASE);
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
    private final MaxChannelClient client = new MaxChannelClient(builder.build());
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void sendsToSignedChatIdAndReadsMessageIdFromBody() throws Exception {
        server.expect(requestTo(BASE + "/messages?chat_id=-123456789012"))
                .andExpect(method(POST))
                .andExpect(header("Authorization", "test-token"))
                .andExpect(content().json("{\"text\":\"hello\"}"))
                .andRespond(withSuccess("""
                        {"message":{"body":{"mid":"mid.example"},"url":"https://max.ru/example"}}""",
                        MediaType.APPLICATION_JSON));

        assertThat(client.send(config(), "hello", List.of()))
                .isEqualTo(new MaxChannelClient.Message("mid.example", "https://max.ru/example"));
        server.verify();
    }

    @Test
    void sendsPhotosAsNativeAttachmentsInArticleOrder() throws Exception {
        String first = "https://myposts.pro/api/public/w/author/media/9/file";
        String second = "https://myposts.pro/api/public/w/author/media/3/file";
        server.expect(requestTo(BASE + "/messages?chat_id=-123456789012"))
                .andExpect(method(POST))
                .andExpect(content().json("""
                        {"text":"hello","attachments":[
                          {"type":"image","payload":{"url":"%s"}},
                          {"type":"image","payload":{"url":"%s"}}
                        ]}""".formatted(first, second), true))
                .andRespond(withSuccess("{\"message\":{\"body\":{\"mid\":\"mid.example\"}}}", MediaType.APPLICATION_JSON));

        assertThat(client.send(config(), "hello", List.of(first, second)).id()).isEqualTo("mid.example");
        server.verify();
    }

    @Test
    void diagnosesNotFoundUsingTheActualChatAndBot() throws Exception {
        server.expect(requestTo(BASE + "/messages?chat_id=-123456789012"))
                .andRespond(withStatus(HttpStatus.NOT_FOUND));
        expectGet("/me", "{\"name\":\"Publisher bot\"}");
        server.expect(requestTo(BASE + "/chats/-123456789012"))
                .andExpect(header("Authorization", "test-token"))
                .andRespond(withStatus(HttpStatus.NOT_FOUND));

        assertThatThrownBy(() -> client.send(config(), "hello", List.of()))
                .isInstanceOf(MaxChannelClient.SetupException.class)
                .hasMessageContaining("чат или канал (HTTP 404)")
                .hasMessageNotContaining("test-token");
        server.verify();
    }

    @Test
    void reportsMissingWritePermissionWithoutPosting() throws Exception {
        expectGet("/me", "{\"name\":\"Publisher bot\"}");
        expectGet("/chats/-123456789012", "{\"type\":\"channel\",\"title\":\"News\"}");
        expectGet("/chats/-123456789012/members/me", "{\"permissions\":[\"read_all_messages\"]}");
        assertThatThrownBy(() -> client.check(config()))
                .isInstanceOf(MaxChannelClient.SetupException.class)
                .hasMessageContaining("write");
        server.verify();
    }

    @Test
    void rejectsPastedLinksInsteadOfExtractingUnrelatedDigits() {
        assertThatThrownBy(() -> client.check(json.createObjectNode()
                .put("accessToken", "test-token").put("chatId", "https://max.ru/news2026")))
                .isInstanceOf(MaxChannelClient.SetupException.class)
                .hasMessageContaining("числовой Chat ID");
        server.verify();
    }

    private void expectGet(String path, String response) {
        server.expect(requestTo(BASE + path)).andExpect(method(GET))
                .andExpect(header("Authorization", "test-token"))
                .andRespond(withSuccess(response, MediaType.APPLICATION_JSON));
    }

    private com.fasterxml.jackson.databind.JsonNode config() {
        return json.createObjectNode().put("accessToken", " Bearer test-token ").put("chatId", "-123456789012");
    }
}
