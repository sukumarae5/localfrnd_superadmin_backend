
const chatService = require("../modules/chat/chat.service");
const notificationService = require("../modules/notifications/notification.service");
const {
  NOTIFICATION_TYPES,
} = require("../modules/notifications/notification.constants");
const chatOptionsRepository = require("../modules/chatOptions/chatoptions.repository");
const chatPresence = require("./chatPresence");


const activeChats = new Map();

function setActiveChat(userId, socketId, otherUserId) {
  const user = String(userId);

  if (!activeChats.has(user)) {
    activeChats.set(user, new Map());
  }

  activeChats.get(user).set(
    socketId,
    String(otherUserId)
  );
}

function isUserViewingChat(userId, otherUserId) {
  const sockets = activeChats.get(String(userId));

  if (!sockets) return false;

  return [...sockets.values()].some(
    (activeUserId) => activeUserId === String(otherUserId)
  );
}

function clearActiveChat(userId, socketId) {
  const user = String(userId);
  const sockets = activeChats.get(user);

  if (!sockets) return;

  sockets.delete(socketId);

  
  if (sockets.size === 0) {
    activeChats.delete(user);
  }
}
function myUserId(socket) {
  const { type, userId } = socket.identity;

  return type === "user" || type === "rj" ? userId : null;
}

function isReceiverConnected(io, receiverId) {
  const room = io.sockets.adapter.rooms.get(`user:${receiverId}`);
  return !!room && room.size > 0;
}

// Authoritative unread count for one conversation, pushed to ONE user's
// sockets (all their devices). The client never increments counters itself.
async function emitUnreadUpdate(io, userId, otherUserId, conversationId, forcedCount) {
  try {
    const unreadCount =
      typeof forcedCount === "number"
        ? forcedCount
        : await chatService.getUnreadCount(conversationId, userId);

    io.to(`user:${userId}`).emit("chat_unread_update", {
      conversationId: String(conversationId),
      otherUserId: String(otherUserId),
      unreadCount,
    });
  } catch (error) {
    console.error("Chat unread update failed:", error.message);
  }
}

// Tells the SENDER that the receiver's device now holds these messages.
function emitDeliveredUpdate(io, senderId, receiverId, conversationId, messageIds) {
  io.to(`user:${senderId}`).emit("chat_delivered_update", {
    conversationId: String(conversationId),
    receiverId: String(receiverId),
    messageIds: messageIds.map(String),
  });
}

function previewFor(message) {
  switch (message.messageType || "text") {
    case "image":
      return "📷 Photo";

    case "video":
      return "🎥 Video";

    case "audio":
      return "🎤 Audio message";

    case "file":
      return `📎 ${message.mediaName || "Document"}`;

    default: {
      const content = message.content || "Message";
      return content.length > 60
        ? `${content.slice(0, 60)}…`
        : content;
    }
  }
}

// Shared publisher for text messages sent through sockets
// and media messages sent through REST.
async function publishChatMessage(io, senderId, receiverId, message) {
  const sender = String(senderId);
  const receiver = String(receiverId);

  const receiverConnected = isReceiverConnected(io, receiver);

  const receiverViewingThisChat =
    receiverConnected && isUserViewingChat(receiver, sender);

  // Deliver the saved message first. Read-receipt failure must not
  // prevent the receiver from receiving an already-saved message.
  const payload = {
    ...message,
    isRead: false,
    delivered: false,
  };

  if (receiverConnected) {
    io.to(`user:${receiver}`).emit("chat_receive", payload);
  }

  io.to(`user:${sender}`).emit("chat_receive", payload);

  // If the receiver is currently viewing this conversation,
  // attempt to mark the message as read after delivery.
   if (receiverViewingThisChat) {
    try {
      await chatService.markMessageRead(
        message.messageId,
        receiver
      );

      const readUpdate = {
        messageId: String(message.messageId),
        readerId: receiver,
      };

      io.to(`user:${sender}`).emit(
        "chat_read_update",
        readUpdate
      );

      io.to(`user:${receiver}`).emit(
        "chat_read_update",
        readUpdate
      );

      emitUnreadUpdate(io, receiver, sender, message.conversationId, 0);
    } catch (error) {
      console.error(
        "Chat automatic read receipt failed:",
        error.message
      );
    }
  }

  // Receiver is outside this conversation: push the real unread count.
  if (!receiverViewingThisChat && receiverConnected) {
    await emitUnreadUpdate(io, receiver, sender, message.conversationId);
  }

  // Do not create a message notification while the receiver
  // is already viewing this conversation.
    // Mute affects notifications only, never message delivery.
  if (!receiverViewingThisChat) {
    let isMuted = false;

    try {
      if (message.conversationId) {
        const mute = await chatOptionsRepository.findMute(
          receiver,
          message.conversationId
        );

        isMuted = Boolean(mute);
      }
    } catch (error) {
      console.error(
        "Chat mute status check failed:",
        error.message
      );

      // Fail closed: don't send a notification if mute status
      // cannot be checked.
      isMuted = true;
    }

    if (!isMuted) {
      try {
        await notificationService.createNotification(
          sender,
          receiver,
          NOTIFICATION_TYPES.MESSAGE,
          previewFor(message)
        );

        if (receiverConnected) {
          io.to(`user:${receiver}`).emit("notification:new", {});
        }
      } catch (error) {
        console.error(
          "Chat notification creation failed:",
          error.message
        );
      }
    }
  }

  return payload;
}

function registerChatHandlers(io) {
  io.on("connection", (socket) => {
    const myId = myUserId(socket);

    if (!myId) return;

        socket.on("chat_presence_watch", async ({ userIds } = {}, ack) => {
      try {
        const requested = (Array.isArray(userIds) ? userIds : []).slice(0, 200);
        const friends = await chatPresence.friendIdsAmong(myId, requested);

        friends.forEach((id) => socket.join(chatPresence.roomFor(id)));

        ack?.({
          success: true,
          statuses: await chatPresence.statusesFor(friends),
        });
      } catch (err) {
        ack?.({ error: err.message });
      }
    });

    socket.on("chat_presence_unwatch", ({ userIds } = {}) => {
      (Array.isArray(userIds) ? userIds : []).forEach((id) =>
        socket.leave(chatPresence.roomFor(id))
      );
    });
    
    // Everything sent to this user while they had no socket is delivered now.
    // Runs on every (re)connect, so offline messages get their double grey tick.
    chatService
      .acknowledgePendingDeliveries(myId)
      .then((groups) => {
        groups.forEach((g) =>
          emitDeliveredUpdate(io, g.senderId, myId, g.conversationId, g.messageIds)
        );
      })
      .catch((error) =>
        console.error("Chat pending delivery sync failed:", error.message)
      );

    // Receiver's device confirms it received message(s) pushed via chat_receive.
    socket.on("chat_delivered", async ({ messageId, messageIds } = {}, ack) => {
      try {
        const ids = [
          ...(Array.isArray(messageIds) ? messageIds : []),
          ...(messageId ? [messageId] : []),
        ].slice(0, 100);

        for (const id of ids) {
          try {
            const result = await chatService.acknowledgeDelivery(id, myId);

            if (result.changed) {
              emitDeliveredUpdate(
                io,
                result.senderId,
                myId,
                result.conversationId,
                [id]
              );
            }
          } catch (error) {
            // Unknown / foreign message id: ignore, never break the batch.
          }
        }

        ack?.({ success: true });
      } catch (err) {
        ack?.({ error: err.message });
      }
    });

    socket.on("chat_send", async ({ receiverId, content } = {}, ack) => {
      try {
        if (!receiverId) {
          return ack?.({
            error: "receiverId is required",
          });
        }

        const { message } = await chatService.sendMessage(
          myId,
          receiverId,
          content
        );

        await publishChatMessage(
          io,
          myId,
          receiverId,
          message
        );

        ack?.({
          success: true,
          message,
        });
      } catch (err) {
        socket.emit("chat_error", {
          message: err.message,
        });

        ack?.({
          error: err.message,
        });
      }
    });

    socket.on("chat_read", async ({ messageId } = {}, ack) => {
      try {
        const { senderId, conversationId } = await chatService.markMessageRead(
          messageId,
          myId
        );

        io.to(`user:${senderId}`).emit("chat_read_update", {
          messageId: String(messageId),
          readerId: String(myId),
        });

        emitUnreadUpdate(io, myId, senderId, conversationId);

        ack?.({ success: true });
      } catch (err) {
        ack?.({ error: err.message });
      }
    });

    socket.on("chat_read_all", async ({ conversationId } = {}, ack) => {
      try {
        const { otherUserId, messageIds, conversationId: convId } =
          await chatService.markConversationRead(
            conversationId,
            myId
          );

        await notificationService.deleteMessageNotification(
          otherUserId,
          myId
        );

        io.to(`user:${otherUserId}`).emit(
          "chat_read_all_update",
          {
            otherUserId: String(myId),
          }
        );

        messageIds.forEach((id) => {
          io.to(`user:${otherUserId}`).emit(
            "chat_read_update",
            {
              messageId: id,
              readerId: String(myId),
            }
          );
        });

        emitUnreadUpdate(io, myId, otherUserId, convId, 0);

        ack?.({ success: true });
      } catch (err) {
        ack?.({ error: err.message });
      }
    });

    socket.on("chat_open", async ({ otherUserId } = {}, ack) => {
      try {
        if (!otherUserId) {
          return ack?.({
            error: "otherUserId is required",
          });
        }

        const {
          conversationId,
          otherUserId: resolvedOtherId,
          messageIds,
        } = await chatService.openConversation(
          myId,
          otherUserId
        );

                setActiveChat(
          myId,
          socket.id,
          resolvedOtherId
        );

        await notificationService.deleteMessageNotification(
          otherUserId,
          myId
        );

        socket.emit("notification_deleted");

        messageIds.forEach((id) => {
          io.to(`user:${resolvedOtherId}`).emit(
            "chat_read_update",
            {
              messageId: id,
              readerId: String(myId),
            }
          );
        });

        if (messageIds.length > 0) {
          io.to(`user:${resolvedOtherId}`).emit(
            "chat_read_all_update",
            {
              otherUserId: String(myId),
            }
          );
        }

        // Opening the conversation zeroes ITS unread count only (all my devices).
        emitUnreadUpdate(io, myId, resolvedOtherId, conversationId, 0);

        ack?.({
          success: true,
          conversationId,
        });
      } catch (err) {
        ack?.({ error: err.message });
      }
    });

    socket.on("chat_close", () => {
  clearActiveChat(myId, socket.id);
});

socket.on("disconnect", () => {
  clearActiveChat(myId, socket.id);
});
  });
}

module.exports = {
  registerChatHandlers,
  publishChatMessage,
};
