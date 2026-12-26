package io.altacod.publisher.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.altacod.publisher.api.dto.PostPayload;
import io.altacod.publisher.api.dto.RegisterRequest;
import io.altacod.publisher.post.PostStatus;
import io.altacod.publisher.post.PostVisibility;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.time.Instant;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PostLocalIdIntegrationTest {

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired PostService postService;

    @Test
    void scheduledArticleStaysOutOfSitemapUntilDueAndCanBeQueuedForOneChannel() throws Exception {
        JsonNode auth = objectMapper.readTree(mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RegisterRequest(
                                "schedule-" + System.nanoTime() + "@example.com", "password-123", "Author"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        String authHeader = "Bearer " + auth.path("accessToken").asText();
        long workspaceId = workspaceId(auth.path("accessToken").asText());
        Instant due = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS).plusSeconds(3600);
        var draft = new PostPayload("Scheduled example", "scheduled-example", "", "text", "<p>text</p>",
                PostVisibility.PUBLIC, PostStatus.SCHEDULED, null, List.of(), false,
                null, false, null, due);
        var created = objectMapper.readTree(mockMvc.perform(post("/api/posts").header("Authorization", authHeader)
                        .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(draft)))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("SCHEDULED"))
                .andReturn().getResponse().getContentAsString());
        long id = created.path("id").asLong();
        mockMvc.perform(get("/sitemap.xml")).andExpect(status().isOk()).andExpect(result ->
                org.assertj.core.api.Assertions.assertThat(result.getResponse().getContentAsString()).doesNotContain("/p/scheduled-example"));
        postService.publishScheduled(workspaceId, id, due.minusSeconds(1));
        org.assertj.core.api.Assertions.assertThat(postService.get(workspaceId, id).status()).isEqualTo(PostStatus.SCHEDULED);
        postService.publishScheduled(workspaceId, id, due);
        org.assertj.core.api.Assertions.assertThat(postService.get(workspaceId, id).status()).isEqualTo(PostStatus.PUBLISHED);
        mockMvc.perform(get("/sitemap.xml")).andExpect(status().isOk()).andExpect(result ->
                org.assertj.core.api.Assertions.assertThat(result.getResponse().getContentAsString()).contains("/p/scheduled-example"));

        mockMvc.perform(put("/api/channels/MAX").header("Authorization", authHeader)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of(
                                "enabled", true, "configJson", "{\"accessToken\":\"test-token\",\"chatId\":\"1\"}"))))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/posts/channel-delivery/MAX").header("Authorization", authHeader))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content[0].id").value(id));
        mockMvc.perform(post("/api/posts/channel-delivery/MAX").header("Authorization", authHeader)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("posts",
                                List.of(java.util.Map.of("postId", id, "date", due.plusSeconds(3600)))))))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/posts/channel-delivery/MAX").header("Authorization", authHeader))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
        mockMvc.perform(get("/api/posts/{id}", id).header("Authorization", authHeader))
                .andExpect(status().isOk()).andExpect(jsonPath("$.outbound[0].deliveryStatus").value("PENDING"))
                .andExpect(jsonPath("$.outbound[0].requestedDeliveryAt").isNotEmpty());
    }

    @Test
    void retryingCreateWithTheSameLocalIdReturnsTheOriginalPost() throws Exception {
        JsonNode auth = objectMapper.readTree(mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RegisterRequest(
                                "local-" + System.nanoTime() + "@example.com", "password-123", "Author"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        String token = auth.path("accessToken").asText();
        long workspaceId = workspaceId(token);
        String localId = UUID.randomUUID().toString();
        PostPayload first = payload("Original text");

        JsonNode created = objectMapper.readTree(mockMvc.perform(post("/api/posts")
                        .header("Authorization", "Bearer " + token)
                        .header("X-Workspace-Id", workspaceId)
                        .header("X-Local-Post-Id", localId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(first)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.localId").value(localId))
                .andExpect(jsonPath("$.contentRevision").value(0))
                .andReturn().getResponse().getContentAsString());

        mockMvc.perform(post("/api/posts")
                        .header("Authorization", "Bearer " + token)
                        .header("X-Workspace-Id", workspaceId)
                        .header("X-Local-Post-Id", localId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload("Changed after lost response"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(created.path("id").asLong()))
                .andExpect(jsonPath("$.bodySource").value("Original text"));

        mockMvc.perform(get("/api/posts")
                        .header("Authorization", "Bearer " + token)
                        .header("X-Workspace-Id", workspaceId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1));

        long postId = created.path("id").asLong();
        mockMvc.perform(put("/api/posts/{id}", postId)
                        .header("Authorization", "Bearer " + token)
                        .header("X-Workspace-Id", workspaceId)
                        .header("X-Post-Revision", 0)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload("First edit"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.contentRevision").value(1));

        mockMvc.perform(put("/api/posts/{id}", postId)
                        .header("Authorization", "Bearer " + token)
                        .header("X-Workspace-Id", workspaceId)
                        .header("X-Post-Revision", 0)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload("Stale edit"))))
                .andExpect(status().isConflict());

        mockMvc.perform(get("/api/posts/{id}", postId)
                        .header("Authorization", "Bearer " + token)
                        .header("X-Workspace-Id", workspaceId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bodySource").value("First edit"))
                .andExpect(jsonPath("$.contentRevision").value(1));
    }

    @Test
    void rejectsInvalidLocalId() throws Exception {
        JsonNode auth = objectMapper.readTree(mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new RegisterRequest(
                                "invalid-local-" + System.nanoTime() + "@example.com", "password-123", "Author"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());

        mockMvc.perform(post("/api/posts")
                        .header("Authorization", "Bearer " + auth.path("accessToken").asText())
                        .header("X-Workspace-Id", workspaceId(auth.path("accessToken").asText()))
                        .header("X-Local-Post-Id", "not-a-uuid")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload("Text"))))
                .andExpect(status().isBadRequest());
    }

    private PostPayload payload(String bodySource) {
        return new PostPayload("Local source", "", "", bodySource, "<p>Text</p>",
                PostVisibility.PUBLIC, PostStatus.DRAFT, null, List.of(), false,
                null, null, null, null);
    }

    private long workspaceId(String token) throws Exception {
        JsonNode me = objectMapper.readTree(mockMvc.perform(get("/api/me")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        return me.path("workspaces").get(0).path("id").asLong();
    }
}
