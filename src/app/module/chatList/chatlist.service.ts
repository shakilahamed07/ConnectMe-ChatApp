import prisma from "@app/shared/prisma.js"


export const getMyChatList = async(userId:string) =>{

const chats = await prisma.chats.findMany({
    where:{
        participant:{
            some:{
                userId:userId
            }
        }
    },
    include:{
        participant:{
            where:{
                userId:{
                    not:userId
                }
            },
            include:{
                user:{
                    select:{
                        id:true,
                        name:true,
                        email:true,
                        profile:true
                    }
                }
            }
        },
        message:{
            orderBy:{
                createdAt:'desc'
            },
            take:1
        }

    }
})

if(!chats) return [];

const chatList: any[] = await Promise.all(
    chats?.map(async(chat)=>{
        const unreadCount = await prisma?.message?.count({
            where:{
                chatId:chat?.id,
                receiverId:userId,
                isSeen:false
            }
        });
        return {
            chatId:chat?.id,
            status:chat?.status,
            user:chat?.participant[0]?.user ?? null,
            lastMessage:chat?.message[0] ?? {},
            unreadCount
        };
    })
);

return chatList?.sort((a , b) => {
    const dateA = a.lastMessage?.createdAt.getTime() ?? 0;
    const dateB = b.lastMessage?.createdAt.getTime() ?? 0;
    return dateB - dateA;
})


}