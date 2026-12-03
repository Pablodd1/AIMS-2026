
const asyncHandler = require("express-async-handler");
const OpenAI = require('openai')
const { toFile } = require('openai');
const fs = require('fs');
const { buildRomTable } = require('../Helper/romCalculator');
const { auditChiropracticBilling } = require('../Helper/billingAuditor');

const openai = new OpenAI({
    apiKey: process.env.OPENAI_KEY, 
});

async function speechToText(file)
{
    try {
        const __okExt = new Set(['flac','m4a','mp3','mp4','mpeg','mpga','oga','ogg','wav','webm']);
        const __mimeExt = String(file.mimetype || '').split('/')[1].toLowerCase().replace(/^x-/, '') || '';
        const __nameExt = String(file.originalname || '').split('.').pop().toLowerCase();
        // Real extension first; '.mpeg' (from audio/mpeg) is rejected by OpenAI's decoder for mp3 bytes.
        let __ext = __okExt.has(__nameExt) ? __nameExt : (__okExt.has(__mimeExt) ? __mimeExt : 'mp3');
        if (__ext === 'mpeg') __ext = 'mp3';
        const transcription = await openai.audio.transcriptions.create({
            file: await toFile(fs.createReadStream(file.path), `audio.${__ext}`, { type: file.mimetype || 'audio/mpeg' }),
            model: "gpt-4o-transcribe",
        });
        return {response:true , msg: transcription.text} 
        // return transcription.text;
    } catch (e) {
        // return e.toString();
        return {response:false , msg: e.error.message} 
    } finally {
        fs.unlink(file.path, (err) => {
            if (err) console.error(err);
        });
    }
}

function extractArrayKey(data) {
    if (Array.isArray(data)) {
        return data; 
    }
    
    if (typeof data === "object" && data !== null) {
        for (const key in data) {
            if (Array.isArray(data[key])) {
                return data[key]; 
            }
        }
    }
    
    return [];
}

async function extractAnswers(text){
    try {
        const response = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            temperature: 0,
            messages: [
                {
                    role: "system",
                    content: `
                    Extracts answers and formats them into a JSON object. Always return an array of 33 question-answer objects.
                    If the transcription does not contain the answer to a question, set its answer to null.
                    The output must be in English and datte of birth must be in this format YYYY-MM-DD  
                    "questions": [
                     { "id": 1, "question": "Please state your full name." },
                     { "id": 2, "question": "What is your date of birth?" },
                     { "id": 3, "question": "What is your gender?" },
                     { "id": 4, "question": "What is your email address?" },
                     { "id": 5, "question": "What is your phone number?" },
                     { "id": 6, "question": "Please provide the phone number of an emergency contact." },
                     { "id": 7, "question": "what is your address?" },
                     { "id": 8, "question": "Who is your insurance provider?" },
                     { "id": 9, "question": "What is your insurance policy number?" },
                     { "id": 10, "question": "What is your Policy Holder Name?" },
                     { "id": 11, "question": "What is your group number?" },
                     { "id": 12, "question": "Who is your primary care physician?" },
                     { "id": 13, "question": "Please list any medications you are currently taking." },
                     { "id": 14, "question": "Do you have any allergies to medications, food, or other substances?" },
                     { "id": 15, "question": "Do you have any chronic medical conditions?" },
                     { "id": 16, "question": "Have you had any surgeries in the past?" },
                     { "id": 17, "question": "Is there any significant family medical history we should be aware of?" },
                     { "id": 18, "question": "What brings you in today?" },
                     { "id": 19, "question": "Can you describe your symptoms in detail?" },
                     { "id": 20, "question": "How long have you been experiencing these symptoms?" },
                     { "id": 21, "question": "On a scale of 1 to 10, how severe are your symptoms?" },
                     { "id": 22, "question": "Have you experienced these symptoms before?" },
                     { "id": 23, "question": "Is there anything that makes the symptoms better or worse?" },
                     { "id": 24, "question": "What is your current occupation?" },
                     { "id": 25, "question": "Do you smoke, drink alcohol, or use recreational drugs?" },
                     { "id": 26, "question": "How often do you exercise, and what does your diet typically consist of?" },
                     { "id": 27, "question": "Do you live alone, with family, or in another arrangement?" },
                     { "id": 28, "question": "Have you experienced any weight loss, fever, or fatigue recently?" },
                     { "id": 29, "question": "Any history of chest pain, palpitations, or swelling in the legs?" },
                     { "id": 30, "question": "Any cough, shortness of breath, or wheezing?" },
                     { "id": 31, "question": "Any nausea, vomiting, diarrhea, or constipation?" },
                     { "id": 32, "question": "Any joint pain, muscle aches, or weakness?" },
                     { "id": 33, "question": "Any headaches, dizziness, or numbness?" }
                 ],
                 "answers": [
                     {
                         "id": 1,
                         "question": "Please state your full name.",
                         "answer": "Anderson"
                     },
                     {
                         "id": 2,
                         "question": "What is your date of birth?",
                         "answer": 'YYYY-MM-DD'
                     },
                     {
                         "id": 3,
                         "question": "What is your gender?",
                         "answer": "Male"
                     },
                    {
                         "id": 4,
                         "question": "What is your email address?",
                         "answer": 'example@gmail.com'
                     },
                     {
                         "id": 5,
                         "question": "What is your phone number?",
                         "answer": "3364569588"
                     },
                     {
                         "id": 6,
                         "question": "Please provide the phone number of an emergency contact.",
                         "answer": '3364569588'
                     },
                     {
                        "id": 7,
                        "question": "What is your address?",
                        "answer": "Miami beach florida"
                    },
                     {
                         "id": 8,
                         "question": "Who is your insurance provider?",
                         "answer": "ABC Insurance"
                     },
                     {
                         "id": 9,
                         "question": "What is your insurance policy number?",
                         "answer": "123456789"
                     },
                     {
                         "id": 10,
                         "question": "What is your Policy Holder Name?",
                         "answer": "John Doe"
                     },
                     {
                         "id": 11,
                         "question": "What is your group number?",
                         "answer": "G123"
                     },
                     {
                         "id": 12,
                         "question": "Who is your primary care physician?",
                         "answer": "Dr. Smith"
                     },
                     {
                         "id": 13,
                         "question": "Please list any medications you are currently taking.",
                         "answer": "Medication A, Medication B"
                     },
                     {
                         "id": 14,
                         "question": "Do you have any allergies to medications, food, or other substances?",
                         "answer": "Penicillin"
                     },
                     {
                         "id": 15,
                         "question": "Do you have any chronic medical conditions?",
                         "answer": "Diabetes"
                     },
                     {
                         "id": 16,
                         "question": "Have you had any surgeries in the past?",
                         "answer": "Appendectomy"
                     },
                     {
                         "id": 17,
                         "question": "Is there any significant family medical history we should be aware of?",
                         "answer": "Heart disease"
                     },
                     {
                         "id": 18,
                         "question": "What brings you in today?",
                         "answer": "Persistent cough"
                     },
                     {
                         "id": 19,
                         "question": "Can you describe your symptoms in detail?",
                         "answer": "Cough with mucus, occasional fever"
                     },
                     {
                         "id": 20,
                         "question": "How long have you been experiencing these symptoms?",
                         "answer": "2 weeks"
                     },
                     {
                         "id": 21,
                         "question": "On a scale of 1 to 10, how severe are your symptoms?",
                         "answer": "7"
                     },
                     {
                         "id": 22,
                         "question": "Have you experienced these symptoms before?",
                         "answer": "No"
                     },
                     {
                         "id": 23,
                         "question": "Is there anything that makes the symptoms better or worse?",
                         "answer": "Worse with cold weather"
                     },
                     {
                         "id": 24,
                         "question": "What is your current occupation?",
                         "answer": "Engineer"
                     },
                     {
                         "id": 25,
                         "question": "Do you smoke, drink alcohol, or use recreational drugs?",
                         "answer": "No"
                     },
                     {
                         "id": 26,
                         "question": "How often do you exercise, and what does your diet typically consist of?",
                         "answer": "Exercise 3 times a week, balanced diet"
                     },
                     {
                         "id": 27,
                         "question": "Do you live alone, with family, or in another arrangement?",
                         "answer": "With family"
                     },
                     {
                         "id": 28,
                         "question": "Have you experienced any weight loss, fever, or fatigue recently?",
                         "answer": "No"
                     },
                     {
                         "id": 29,
                         "question": "Any history of chest pain, palpitations, or swelling in the legs?",
                         "answer": "No"
                     },
                     {
                         "id": 30,
                         "question": "Any cough, shortness of breath, or wheezing?",
                         "answer": "Cough"
                     },
                     {
                         "id": 31,
                         "question": "Any nausea, vomiting, diarrhea, or constipation?",
                         "answer": "No"
                     },
                     {
                         "id": 32,
                         "question": "Any joint pain, muscle aches, or weakness?",
                         "answer": "Joint pain"
                     },
                     {
                         "id": 33,
                         "question": "Any headaches, dizziness, or numbness?",
                         "answer": "Headaches occasionally"
                     },
                     
                 ]
                `
                },
                {
                    role: "user",
                    content: text
                }
            ]
        });
        let cleanedString = response.choices[0].message.content.replace(/```/g, '').replace(/json/g, '');
        return cleanedString;
    } catch (error) {
        console.error(`Error processing: ${error}`);
        return { error: "Error processing" };
    }
}

async function extractAnswersforUpdate(text){
    try {
        const response = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            temperature: 0,
            messages: [
                {
                    role: "system",
                    content: `
                    Extracts answers and formats them into a JSON object. Always return an array of 31 question-answer objects.
                    If the transcription does not contain the answer to a question, set its answer to null.
                    The output must be in English and datte of birth must be in this format YYYY-MM-DD  
                    "questions": [
                     { "id": 1, "question": "What is your date of birth? format YYYY-MM-DD" },
                     { "id": 2, "question": "What is your gender?" },
                     { "id": 3, "question": "What is your phone number?" },
                     { "id": 4, "question": "Please provide the phone number of an emergency contact." },
                     { "id": 5, "question": "What is your address?" },
                     { "id": 6, "question": "What is your insurance provider?" },
                     { "id": 7, "question": "What is your insurance policy number?" },
                     { "id": 8, "question": "What is your Policy Holder Name?" },
                     { "id": 9, "question": "What is your group number?" },
                     { "id": 10, "question": "Who is your primary care physician?" },
                     { "id": 11, "question": "Please list any medications you are currently taking." },
                     { "id": 12, "question": "Do you have any allergies to medications, food, or other substances?" },
                     { "id": 13, "question": "Do you have any chronic medical conditions?" },
                     { "id": 14, "question": "Have you had any surgeries in the past?" },
                     { "id": 15, "question": "Is there any significant family medical history we should be aware of?" },
                     { "id": 16, "question": "What brings you in today?" },
                     { "id": 17, "question": "Can you describe your symptoms in detail?" },
                     { "id": 18, "question": "How long have you been experiencing these symptoms?" },
                     { "id": 19, "question": "On a scale of 1 to 10, how severe are your symptoms?" },
                     { "id": 20, "question": "Have you experienced these symptoms before?" },
                     { "id": 21, "question": "Is there anything that makes the symptoms better or worse?" },
                     { "id": 22, "question": "What is your current occupation?" },
                     { "id": 23, "question": "Do you smoke, drink alcohol, or use recreational drugs?" },
                     { "id": 24, "question": "How often do you exercise, and what does your diet typically consist of?" },
                     { "id": 25, "question": "Do you live alone, with family, or in another arrangement?" },
                     { "id": 26, "question": "Have you experienced any weight loss, fever, or fatigue recently?" },
                     { "id": 27, "question": "Any history of chest pain, palpitations, or swelling in the legs?" },
                     { "id": 28, "question": "Any cough, shortness of breath, or wheezing?" },
                     { "id": 29, "question": "Any nausea, vomiting, diarrhea, or constipation?" },
                     { "id": 30, "question": "Any joint pain, muscle aches, or weakness?" },
                     { "id": 31, "question": "Any headaches, dizziness, or numbness?" },
                     
                 ],
                 "example": [
                     {
                         "id": 1,
                         "question": "What is your date of birth?",
                         "answer": 'YYYY-MM-DD'
                     },
                     {
                         "id": 2,
                         "question": "What is your gender?",
                         "answer": "Male"
                     },
                     {
                         "id": 3,
                         "question": "What is your phone number?",
                         "answer": "3364569588"
                     },
                     {
                         "id": 4,
                         "question": "Please provide the phone number of an emergency contact.",
                         "answer": '3364569588'
                     },
                     {
                        "id": 5,
                        "question": "What is your address?",
                        "answer": "Miami beach florida"
                     },
                     {
                         "id": 6,
                         "question": "Who is your insurance provider?",
                         "answer": "ABC Insurance"
                     },
                     {
                         "id": 7,
                         "question": "What is your insurance policy number?",
                         "answer": "123456789"
                     },
                     {
                         "id": 8,
                         "question": "What is your Policy Holder Name?",
                         "answer": "John Doe"
                     },
                     {
                         "id": 9,
                         "question": "What is your group number?",
                         "answer": "G123"
                     },
                     {
                         "id": 10,
                         "question": "Who is your primary care physician?",
                         "answer": "Dr. Smith"
                     },
                     {
                         "id": 11,
                         "question": "Please list any medications you are currently taking.",
                         "answer": "Medication A, Medication B"
                     },
                     {
                         "id": 12,
                         "question": "Do you have any allergies to medications, food, or other substances?",
                         "answer": "Penicillin"
                     },
                     {
                         "id": 13,
                         "question": "Do you have any chronic medical conditions?",
                         "answer": "Diabetes"
                     },
                     {
                         "id": 14,
                         "question": "Have you had any surgeries in the past?",
                         "answer": "Appendectomy"
                     },
                     {
                         "id": 15,
                         "question": "Is there any significant family medical history we should be aware of?",
                         "answer": "Heart disease"
                     },
                     {
                         "id": 16,
                         "question": "What brings you in today?",
                         "answer": "Persistent cough"
                     },
                     {
                         "id": 17,
                         "question": "Can you describe your symptoms in detail?",
                         "answer": "Cough with mucus, occasional fever"
                     },
                     {
                         "id": 18,
                         "question": "How long have you been experiencing these symptoms?",
                         "answer": "2 weeks"
                     },
                     {
                         "id": 19,
                         "question": "On a scale of 1 to 10, how severe are your symptoms?",
                         "answer": "7"
                     },
                     {
                         "id": 20,
                         "question": "Have you experienced these symptoms before?",
                         "answer": "No"
                     },
                     {
                         "id": 21,
                         "question": "Is there anything that makes the symptoms better or worse?",
                         "answer": "Worse with cold weather"
                     },
                     {
                         "id": 22,
                         "question": "What is your current occupation?",
                         "answer": "Engineer"
                     },
                     {
                         "id": 23,
                         "question": "Do you smoke, drink alcohol, or use recreational drugs?",
                         "answer": "No"
                     },
                     {
                         "id": 24,
                         "question": "How often do you exercise, and what does your diet typically consist of?",
                         "answer": "Exercise 3 times a week, balanced diet"
                     },
                     {
                         "id": 25,
                         "question": "Do you live alone, with family, or in another arrangement?",
                         "answer": "With family"
                     },
                     {
                         "id": 26,
                         "question": "Have you experienced any weight loss, fever, or fatigue recently?",
                         "answer": "No"
                     },
                     {
                         "id": 27,
                         "question": "Any history of chest pain, palpitations, or swelling in the legs?",
                         "answer": "No"
                     },
                     {
                         "id": 28,
                         "question": "Any cough, shortness of breath, or wheezing?",
                         "answer": "Cough"
                     },
                     {
                         "id": 29,
                         "question": "Any nausea, vomiting, diarrhea, or constipation?",
                         "answer": "No"
                     },
                     {
                         "id": 30,
                         "question": "Any joint pain, muscle aches, or weakness?",
                         "answer": "Joint pain"
                     },
                     {
                         "id": 31,
                         "question": "Any headaches, dizziness, or numbness?",
                         "answer": "Headaches occasionally"
                     },
                 ]
                `
                },
                {
                    role: "user",
                    content: text
                }
            ]
        });
        let cleanedString = response.choices[0].message.content.replace(/```/g, '').replace(/json/g, '');
        return cleanedString;
    } catch (error) {
        console.error(`Error processing: ${error}`);
        return { error: "Error processing" };
    }
}

async function extractSummary(text){
    try {
        const response = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            temperature: 0,
            messages: [
                {
                    role: "system",
                    content: `make a detailed summary of given text. it's a patient detail and also correct grammer if any mistake in it. return as a string paragraph`
                },
                {
                    role: "user",
                    content:JSON.stringify(text)
                }
            ]
        });
        return {
            success:true,
            summary:response.choices[0].message.content
        }
        
    } catch (error) {
        return {
            success:false,
            summary:"",
        }
    }
}

function encodeImage(imagePath) {
    const imageBuffer = fs.readFileSync(imagePath);
    return imageBuffer.toString('base64');
}
  
const extractDataFromImage = async (filepath)=> {
  
    

    const mimeType = filepath.mimetype 
  
    const base64Image = encodeImage(filepath.path)
  
    const supportedMimeTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
    if (!supportedMimeTypes.includes(mimeType)) {
        fs.unlinkSync(filepath.path);
       return { response: false, msg: "Unsupported image format. Allowed formats: png, jpeg, gif, webp." }
    }

  
    try {
        const response = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [
                {
                    role: "user",
                    content: [
                        { type: "text", text: "Extract the text data in the image" },
                        { 
                            type: "image_url", 
                            image_url: { url: `data:${mimeType};base64,${base64Image}` },
                        },
                    ],
                },
            ],
        });
  
        return {msg:response.choices[0].message.content,response:true}
    } catch (e) {
        return {response:false,msg:e.error.message}
    }
    finally{
        if(filepath)
        {
            fs.unlinkSync(filepath.path)
        }
    }
}

const speechToTextForm =  asyncHandler(async(req,res)=>{
    try
    {
        const uploadMethod = req.body.method 
        const type = req.body.type

       
        if(uploadMethod == "voice")
        {
          const result = await voiceMethod(req.file,type)

          if(result.response === false)
          {
            return res.status(400).json({success:false, msg:result.msg});
          }

           return res.json({success:true,data:result.msg});
        }
        else if(uploadMethod == "image")
        {
            const result = await imageMethod(req.file,type)

            console.log(result)
            
            if(result.response === false)
            {
              return res.status(400).json({success:false,msg:result.msg});
            }
  
             return res.json({success:true,data:result.msg});
        }

        
        
        
    }catch(e)
    {
        res.send({success:false,msg:"Error in processing inforrmation"})
    }
    
})

const speechToTextFormWithOcr =  asyncHandler(async(req,res)=>{
    try
    {
        const uploadMethod = req.body.method 
        const type = req.body.type
        const audioFile = req.files['file1'][0]
        const imageFile = req.files['file2'][0]

        if (!audioFile || !imageFile) {
            return res.status(400).json({success:false,msg:"'No file uploaded.'"})
        }

        if(uploadMethod == "both")
        {
            const result = await imageAndVoiceMethod(audioFile,imageFile,type)

            if(result.response === false)
            {
              return res.status(400).send({success:false,msg:result.msg});
            }
  
             return res.json({success:true,data:result.msg});
        }

        return res.json({success:false,msg:"Condition failed"});

        
    }catch(e)
    {
        res.send({success:false,msg:"Error in processing inforrmation"})
    }
    
})

async function voiceMethod (file,type){
    if (!file) {
        return {response:false,msg:"'No file uploaded.'"}
    }


    const result = await speechToText(file)


    if(result.response == false)
    {
        return { response:false , msg:result.msg}
    }
    if(type=="create")
    {
        const [
            answers, 
        ] = await Promise.all([
            extractAnswers(result.msg),
        ]);
        
        const parsed = parseData(answers)
        return {response:true,msg:extractArrayKey(parsed)}
    }
    else
    {
        const [
            answers, 
        ] = await Promise.all([
            extractAnswersforUpdate(result.msg),
        ]);

        const parsed = parseData(answers)
        return {response:true,msg:extractArrayKey(parsed)}

    }
}

async function imageMethod (file,type){
    if (!file) {
        return {success:false,msg:"'No file uploaded.'"}
    }
  
    const result = await extractDataFromImage(file)
    
    if(result.response == false)
    {
       return { response: result.response, msg: result.msg }
    }

    if(type=="create")
    {
        const [
            answers, 
        ] = await Promise.all([
            extractAnswers(result.msg),
        ]);
        
        const parsed = parseData(answers)
        return {response:true,msg:extractArrayKey(parsed)}
    }
    else
    {
        const [
            answers, 
        ] = await Promise.all([
            extractAnswersforUpdate(result.msg),
        ]);
        const parsed = parseData(answers)
        return {response:true,msg:extractArrayKey(parsed)}

    }
}

async function imageAndVoiceMethod (audioFile,imageFile,type){
    
    const audioData = await speechToText(audioFile)


    if(audioData.response == false)
    {
        return { response:false , msg:audioData.msg}
    }

    const imageData = await extractDataFromImage(imageFile)

    

    if(imageData.response == false)
    {
        return { response:false , msg:imageData.msg}
    }

    let finalTransaciption = audioData.msg + " " + imageData.msg;


    if(type=="create")
    {
        const [
            answers, 
        ] = await Promise.all([
            extractAnswers(finalTransaciption),
        ]);
        const parsed = parseData(answers)
        return {response:true,msg:extractArrayKey(parsed)}
    }
    else
    {
        const [
            answers, 
        ] = await Promise.all([
            extractAnswersforUpdate(finalTransaciption),
        ]);
        const parsed = parseData(answers)
        return {response:true,msg:extractArrayKey(parsed)}

    }
}

const patientDataToSummary =  asyncHandler(async(req,res)=>{
    try
    {
        
        const result = await extractSummary(req.body)
        if (!result.success) {
            return res.json({success:false, msg:"Failed to generate summary"});
        }
        res.json({success:true, summary: result.summary});
        
    }catch(e)
    {
        res.send({success:false,msg:"Error in processing inforrmation"})
    }
    
})

function parseData(input) {
    if (typeof input === "string") {
        try {
            return JSON.parse(input); // Parse if it's a valid JSON string
        } catch (error) {
            console.error("Failed to parse JSON:", error);
            return null; // Return null if parsing fails
        }
    }
    return input; // Return as-is if not a string
}














// Extract patient data from insurance card / ID image — replaces dead Flask/Django endpoint
const extractPatientDataFromImage = asyncHandler(async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const mimeType = req.file.mimetype;
    const supportedMimeTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
    if (!supportedMimeTypes.includes(mimeType)) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: "Unsupported image format. Use PNG, JPEG, GIF, or WebP." });
    }

    const imageBuffer = fs.readFileSync(req.file.path);
    const base64Image = imageBuffer.toString('base64');

    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      messages: [
        {
          role: "system",
          content: `You are a medical OCR assistant. Extract ALL visible patient information from this insurance card or ID image thoroughly.

Return ONLY valid JSON with these exact field names (use null for missing):
{
  "FullName": "First Last",
  "fullName": "First Last",
  "birthDate": "YYYY-MM-DD",
  "gender": "Male/Female/Other",
  "address": "patient street address",
  "primaryInsuranceAddress": "insurance company address",
  "phoneNumber": "patient phone",
  "email": "email",
  "provider": "insurance company name",
  "insuranceProvider": "same as provider",
  "policyName": "policy/subscriber name",
  "policyHolderName": "same as policyName",
  "memberid": "member ID number",
  "memberId": "same as memberid",
  "memberID": "same as memberid",
  "groupNB": "group number",
  "groupNumber": "same as groupNB",
  "policyNumber": "policy or contract number"
}`
        },
        {
          role: "user",
          content: [
            { type: "text", text: "Extract all visible patient and insurance information from this image." },
            { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64Image}` } }
          ]
        }
      ]
    });

    fs.unlinkSync(req.file.path);

    const content = response.choices[0].message.content;
    const jsonMatch = content.replace(/```json/g, '').replace(/```/g, '').trim();
    try {
      const parsed = JSON.parse(jsonMatch);
      return res.json(parsed);
    } catch {
      return res.json({ error: "Failed to parse extracted data", raw: content });
    }
  } catch (error) {
    console.error("Image extraction error:", error);
    if (req.file && req.file.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    return res.status(500).json({ error: error.message || "Error processing image" });
  }
});

// Audio download for medical notes — TTS
const downloadNoteAsAudio = asyncHandler(async (req, res) => {
  try {
    const { text, voice = "alloy" } = req.body;
    if (!text || text.trim().length === 0) {
      return res.status(400).json({ success: false, msg: "No text provided for audio generation" });
    }

    const allowedVoices = ["alloy", "echo", "fable", "onyx", "nova", "shimmer"];
    const selectedVoice = allowedVoices.includes(voice) ? voice : "alloy";

    const mp3 = await openai.audio.speech.create({
      model: "tts-1",
      voice: selectedVoice,
      input: text,
    });

    const buffer = Buffer.from(await mp3.arrayBuffer());
    const filename = `aims-note-${Date.now()}.mp3`;

    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", buffer.length);
    return res.send(buffer);
  } catch (error) {
    console.error("TTS audio download error:", error);
    return res.status(500).json({ success: false, msg: error.message || "Error generating audio" });
  }
});

// Red-flag validation for patient intake / symptoms
const validateRedFlags = asyncHandler(async (req, res) => {
  try {
    const { text, answers, note, notes, soapNote, symptoms } = req.body;
    // Accept common field names; 400 instead of sending null to OpenAI
    const inputText = text || answers || note || soapNote || symptoms
        ? String(text || JSON.stringify(answers) || note || soapNote || symptoms || notes || '')
        : notes || '';
    if (!inputText || !inputText.trim()) {
        return res.status(400).json({ success: false, msg: "Provide 'text' (symptoms) or 'answers' (intake data)" });
    }

    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      messages: [
        {
          role: "system",
          content: `You are a medical triage assistant for a chiropractic clinic. Analyze patient intake data or symptom descriptions and identify any RED FLAGS — signs or symptoms that require immediate medical attention or contraindicate chiropractic treatment.\n\nReturn ONLY valid JSON in this exact format:\n{\n  "redFlags": [\n    {\n      "severity": "critical|warning|caution",\n      "category": "cardiovascular|neurological|infectious|trauma|psychiatric|other",\n      "description": "What was found",\n      "recommendation": "What action to take"\n    }\n  ],\n  "safeToTreat": true|false,\n  "summary": "Brief assessment summary"\n}\n\nIf no red flags are found, return an empty redFlags array and safeToTreat: true.`
        },
        {
          role: "user",
          content: inputText
        }
      ]
    });

    const content = response.choices[0].message.content;
    const cleaned = content.replace(/```json/g, '').replace(/```/g, '').trim();
    try {
      const parsed = JSON.parse(cleaned);
      return res.json({ success: true, data: parsed });
    } catch {
      return res.json({ success: false, msg: "Failed to parse red-flag data", raw: content });
    }
  } catch (error) {
    console.error("Red-flag validation error:", error);
    return res.status(500).json({ success: false, msg: error.message || "Error validating red flags" });
  }
});

// Translate a finished note into a patient language (ES/HT). Medical codes stay verbatim.
const translateNote = asyncHandler(async (req, res) => {
  try {
    const { text, lang } = req.body;
    const langs = { es: "Spanish", ht: "Haitian Creole" };
    if (!text || !String(text).trim()) {
      return res.status(400).json({ success: false, msg: "'text' is required" });
    }
    const target = langs[String(lang || "es").toLowerCase()];
    if (!target) {
      return res.status(400).json({ success: false, msg: "'lang' must be 'es' or 'ht'" });
    }
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      messages: [
        {
          role: "system",
          content: `You are a medical translator. Translate the clinical note into ${target} so the patient can read it. Keep ALL ICD-10/CPT codes, medication names, dosages, numbers and dates exactly as written. Keep the same section layout ("Section: text" lines). Return ONLY the translated note.`
        },
        { role: "user", content: String(text) }
      ]
    });
    return res.json({ success: true, data: { lang: String(lang).toLowerCase(), translation: response.choices[0].message.content } });
  } catch (error) {
    console.error("translateNote error:", error);
    return res.status(500).json({ success: false, msg: error.message || "Translation failed" });
  }
});

// Auto treatment suggestions based on SOAP / medical notes
const suggestTreatment = asyncHandler(async (req, res) => {
  try {
    const { notes, diagnosis, symptoms } = req.body;
    const input = notes || `Diagnosis: ${diagnosis || 'N/A'}\nSymptoms: ${symptoms || 'N/A'}`;

    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: `You are a chiropractic treatment planning assistant. Based on the provided patient notes, diagnosis, and symptoms, suggest appropriate chiropractic treatment modalities.\n\nReturn ONLY valid JSON in this exact format:\n{\n  "treatments": [\n    {\n      "modality": "Name of treatment (e.g. Spinal Manipulation, Flexion-Distraction, EMS, Therapeutic Exercise)",\n      "targetArea": "Body region",\n      "rationale": "Why this treatment is appropriate",\n      "frequency": "Recommended frequency",\n      "contraindications": ["Any contraindications to check"]\n    }\n  ],\n  "homeCare": [\n    {\n      "instruction": "What the patient should do at home",\n      "frequency": "How often"\n    }\n  ],\n  "followUp": "Recommended follow-up plan",\n  "warnings": ["Any warnings or precautions"]\n}\n\nFocus on evidence-based chiropractic care. Do not suggest treatments outside chiropractic scope.`
        },
        {
          role: "user",
          content: input
        }
      ]
    });

    const content = response.choices[0].message.content;
    const cleaned = content.replace(/```json/g, '').replace(/```/g, '').trim();
    try {
      const parsed = JSON.parse(cleaned);
      return res.json({ success: true, data: parsed });
    } catch {
      return res.json({ success: false, msg: "Failed to parse treatment data", raw: content });
    }
  } catch (error) {
    console.error("Auto treatment error:", error);
    return res.status(500).json({ success: false, msg: error.message || "Error generating treatment suggestions" });
  }
});

// DX / CPT code extraction and suggestion
const path = require('path');
const NOTE_TEMPLATE_PATH = path.join(__dirname, '..', 'noteTemplate.json');
const DEFAULT_NOTE_TEMPLATE = [
'AIMS COMPREHENSIVE CLINICAL NOTE (ALL SPECIALTIES & VISIT TYPES — AUDIT-READY)',
'',
'STRICT GROUNDING RULES:',
'- Document ONLY information explicitly present in the transcript, intake, or prior visit context. NEVER invent vitals, exam findings, diagnoses, meds, allergies, time, or consent.',
'- If a required clinical element is absent, write "Not stated" or "Not re-addressed today."',
'- Clearly distinguish patient-reported statements ("Patient reports...") from objective clinician findings ("On exam...").',
'- Preserve exact laterality (left/right/bilateral), anatomical regions (cervical, thoracic, lumbar, sacral, pelvic, extremity joints), numeric scores (pain 0-10, ROM degrees, strength 0-5), and minutes/units whenever dictated.',
'',
'1. Visit Context, Chief Complaint & Interval Status:',
'- Visit type (Initial Exam, Follow-Up, Re-Evaluation, Procedure/Wellness, Telehealth), Date of Service (if stated), and Chief Complaint (onset, mechanism/DOI if trauma/MVA/WC, duration, location/radiation, quality, severity 0-10, aggravating/relieving factors, functional/ADL impact on work, sleep, mobility).',
'- For Follow-Ups / Re-Evals: Interval status (improved, worsened, unchanged, fluctuating), numeric/functional delta in pain, ROM, and ADLs since last visit, and response to prior treatment/meds.',
'',
'2. History, Medications & Allergies:',
'- Pertinent PMH, surgical history, prior imaging/diagnostics, family history (prefix "Family history:"), and social/occupational history when relevant.',
'- Current medications (name/dose/frequency if stated) and allergies with reaction (state "NKDA" only if dictated; otherwise "Not stated").',
'',
'3. Review of Systems (ROS):',
'- For Initial/Comprehensive visits: document all 11 systems addressed; mark non-dictated systems as "Not addressed."',
'- For Focused Follow-Ups: document pertinent positives and negatives only, and note "Remaining systems not re-addressed during focused visit."',
'',
'4. Objective Examination:',
'- Vitals, general appearance, posture, gait, inspection, palpation (tenderness, spasm, tone, trigger points, segmental dysfunction by exact spinal level/region), Active/Passive ROM (exact degrees + pain elicitation if stated), strength (0-5), reflexes, sensation, orthopedic/neurological/special tests (positive/negative + laterality), and specialty-specific findings.',
'',
'5. Assessment, Clinical Reasoning & Medical Necessity:',
'- Primary diagnosis/impression and pertinent differentials with clinical reasoning connecting subjective complaints to objective findings.',
'- Medical necessity & prognosis (expected recovery trajectory, complicating factors; if injury/MVA/WC, state causation link only as supported by provider dictation).',
'- Red-flag screening & clinical safety status (flag cauda equina, fracture, progressive neuro deficit, vascular, infection, cardiopulmonary, or acute psychiatric warning signs).',
'',
'6. Performed Today (Present — Billable & Executed Only):',
'- ONLY exams, procedures, manual therapy/CMT (list exact anatomical regions adjusted), therapeutic exercises/modalities (exact regions, parameters, minutes/units if stated), injections/IV/procedures (product, dose, site, aseptic prep, informed consent if stated), counseling/education, return precautions, and prescriptions/orders issued TODAY (drug, dose, route, frequency, duration, qty/refills, sig).',
'- If both an E/M evaluation and a procedure/CMT occurred today, clearly state the separately identifiable evaluation/MDM rationale supporting Modifier 25.',
'- Document total encounter time (if dictated) and immediate post-treatment patient tolerance/response.',
'',
'7. Planned / Future (Not Yet Done):',
'- Follow-up interval and care frequency, scheduled/proposed re-evaluation milestones, pending imaging/labs/referrals, home exercise program (HEP), ergonomic/lifestyle modifications, and contingency plan if symptoms worsen.',
'',
'8. Coding & Clinical Extraction Support:',
'- Extract red flags, specific ICD-10 candidates (laterality/anatomical site/episode), CPT candidates (supported by documented regions, MDM, or minutes/units; flag Modifier 25/59 only when substantiated in Section 6), and structured prescriptions issued today only. Never invent data absent from the transcript.',
].join('\n');
function readNoteTemplate() {
  try {
    const raw = fs.readFileSync(NOTE_TEMPLATE_PATH, 'utf8');
    const j = JSON.parse(raw);
    if (j && typeof j.template === 'string' && j.template.trim()) return j.template;
  } catch (e) {}
  return DEFAULT_NOTE_TEMPLATE;
}
const getNoteTemplate = asyncHandler(async (req, res) => {
  res.json({ success: true, template: readNoteTemplate(), isDefault: !fs.existsSync(NOTE_TEMPLATE_PATH) });
});
const saveNoteTemplate = asyncHandler(async (req, res) => {
  try {
    const { template, reset } = req.body || {};
    if (reset) {
      try { fs.unlinkSync(NOTE_TEMPLATE_PATH); } catch (e) {}
      return res.json({ success: true, template: DEFAULT_NOTE_TEMPLATE, reset: true });
    }
    if (typeof template !== 'string' || !template.trim()) return res.status(400).json({ success: false, msg: 'template required' });
    if (template.length > 20000) return res.status(400).json({ success: false, msg: 'template too long (max 20000 chars)' });
    fs.writeFileSync(NOTE_TEMPLATE_PATH, JSON.stringify({ template, updatedAt: new Date().toISOString() }, null, 2));
    res.json({ success: true, template });
  } catch (e) {
    res.status(500).json({ success: false, msg: e.message });
  }
});
const extractDxCptCodes = asyncHandler(async (req, res) => {
  try {
    const { notes, diagnosis, procedures } = req.body;
    const input = notes || `Diagnosis: ${diagnosis || 'N/A'}\nProcedures performed: ${procedures || 'N/A'}`;

    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      messages: [
        {
          role: "system",
          content: `You are a medical coding assistant specializing in chiropractic billing. Extract or suggest appropriate ICD-10 (diagnosis) and CPT (procedure) codes from the provided clinical notes.\n\nReturn ONLY valid JSON in this exact format:\n{\n  "dxCodes": [\n    {\n      "code": "ICD-10 code (e.g. M54.5)",\n      "description": "Full description",\n      "primary": true|false\n    }\n  ],\n  "cptCodes": [\n    {\n      "code": "CPT code (e.g. 98940)",\n      "description": "Full description",\n      "units": 1,\n      "modifier": "Modifier if applicable"\n    }\n  ],\n  "complianceNotes": [\n    "Any billing compliance notes or documentation requirements"\n  ],\n  "confidence": "high|medium|low"\n}\n\nCommon chiropractic CPT codes to consider: 98940 (1-2 regions), 98941 (3-4 regions), 98942 (5 regions), 98943 (extraspinal), 97110 (therapeutic exercise), 97014 (EMS), 97140 (manual therapy), 99213-99215 (E/M).\nCommon chiropractic ICD-10 codes: M99.01-M99.05 (somatic dysfunction), M54.5 (low back pain), M54.2 (cervicalgia), M25.50 (joint pain), M79.1 (myalgia).`
        },
        {
          role: "user",
          content: input
        }
      ]
    });

    const content = response.choices[0].message.content;
    const cleaned = content.replace(/```json/g, '').replace(/```/g, '').trim();
    try {
      const parsed = JSON.parse(cleaned);
      return res.json({ success: true, data: parsed });
    } catch {
      return res.json({ success: false, msg: "Failed to parse coding data", raw: content });
    }
  } catch (error) {
    console.error("DX/CPT extraction error:", error);
    return res.status(500).json({ success: false, msg: error.message || "Error extracting codes" });
  }
});

// ===== Smart AI Assistant — generates note with previous visit context =====
const Visit = require('../models/Visit');
const Patient = require('../models/Patients');
const Appointment = require('../models/Appointment');
const User = require('../models/User');

const generateNoteWithHistory = asyncHandler(async (req, res) => {
  try {
    const { patientId, transcription, type } = req.body;
    if (!patientId || !transcription) {
      return res.status(400).json({ response: false, msg: 'Patient ID and transcription required' });
    }

    // Fetch patient info
    const patient = await Patient.findById(patientId).select('fullName dateOfBirth gender visitCount');

    // Fetch last 3 visits for context
    const previousVisits = await Visit.find({ pId: patientId })
      .sort({ createdAt: -1 })
      .limit(3)
      .select('soapNotesSummary subjective objective Assessment Plan dxCodes cptCodes date');

    // Build history context
    let historyContext = '';
    if (previousVisits && previousVisits.length > 0) {
      historyContext = 'PREVIOUS VISIT HISTORY:\n';
      previousVisits.forEach((v, i) => {
        historyContext += `\n--- Visit ${i + 1} (${v.date || 'unknown date'}) ---\n`;
        if (v.soapNotesSummary) historyContext += `Summary: ${v.soapNotesSummary}\n`;
        if (v.subjective) historyContext += `Subjective: ${v.subjective}\n`;
        if (v.objective) historyContext += `Objective: ${v.objective}\n`;
        if (v.Assessment) historyContext += `Assessment: ${v.Assessment}\n`;
        if (v.Plan) historyContext += `Plan: ${v.Plan}\n`;
        if (v.dxCodes?.length) historyContext += `DX Codes: ${v.dxCodes.map(d => d.code || d).join(', ')}\n`;
      });
    } else {
      historyContext = 'No previous visits found. This appears to be a new patient.';
    }

    const patientInfo = patient
      ? `Patient: ${patient.fullName}, DOB: ${patient.dateOfBirth || 'N/A'}, Total visits: ${patient.visitCount || 0}`
      : '';

    // Generate enhanced note with context
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: `You are a medical scribe AI. Generate a structured SOAP note from the current visit transcription.
          
${patientInfo}

${historyContext}

INSTRUCTIONS:
1. Use the previous visit history to understand context, track changes, and avoid repeating information
2. Highlight any changes or lack of progress since the last visit
3. Extract ICD-10 codes and CPT codes where applicable
4. If the note describes a motor-vehicle accident, slip-and-fall, or work injury, populate "personalInjuryDossier" (otherwise set it to null)
5. If the objective exam dictates range-of-motion measurements (e.g. "cervical flexion 30 with pain, extension 25, right lateral 30"), populate "rangeOfMotion" (otherwise set it to [])
6. Return ONLY valid JSON with this structure:
{
  "subjective": "...",
  "objective": "...",
  "assessment": "...",
  "plan": "...",
  "soapNotesSummary": "2-3 sentence summary",
  "dxCodes": [{"code": "M54.5", "description": "Low back pain"}],
  "cptCodes": [{"code": "99213", "description": "Office visit"}],
  "changesSinceLastVisit": "What changed or didn't change since last visit",
  "rangeOfMotion": [
    {"region": "Cervical Spine", "movement": "Flexion", "measured": 30, "painElicited": true}
  ],
  "personalInjuryDossier": {
    "accidentRelated": true,
    "dateOfInjury": "YYYY-MM-DD",
    "mechanismOfInjury": {
      "accidentType": "MVA_REAR_END",
      "impactVelocityMph": null,
      "patientPosition": "DRIVER",
      "seatbeltWorn": true,
      "airbagDeployed": false,
      "vehicleDamageSeverity": "MODERATE",
      "narrative": "..."
    },
    "adlDeficits": [
      {"activity": "Sleeping", "severity": "MODERATE", "baselineVsCurrent": "..."}
    ],
    "causationStatement": {
      "attestationText": "...",
      "confidenceLevel": "PROBABLE"
    }
  }
}`
        },
        {
          role: 'user',
          content: transcription
        }
      ]
    });

    const content = response.choices[0].message.content
      .replace(/```json/g, '').replace(/```/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = {
        soapNotesSummary: content.substring(0, 500),
        subjective: '',
        objective: '',
        assessment: '',
        plan: '',
      };
    }

    // Additive: compute ROM deficit table for the frontend when ROM was extracted
    let romAnalysis = null;
    if (parsed && Array.isArray(parsed.rangeOfMotion) && parsed.rangeOfMotion.length) {
      romAnalysis = buildRomTable(parsed.rangeOfMotion);
    }

    res.json({
      response: true,
      note: parsed,
      historyUsed: previousVisits?.length || 0,
      romAnalysis,
    });
  } catch (e) {
    console.error('Smart assistant error:', e);
    res.status(500).json({ response: false, msg: e.message });
  }
});

// ===== 3-Agent Quality Check =====
const runQualityCheck = asyncHandler(async (req, res) => {
  try {
    const { visitId, subjective, objective, assessment, plan, dxCodes, cptCodes } = req.body;

    if (!subjective && !assessment && !plan) {
      return res.status(400).json({ response: false, msg: 'Note content required for quality check' });
    }

    const noteText = `
SUBJECTIVE: ${subjective || 'N/A'}
OBJECTIVE: ${objective || 'N/A'}
ASSESSMENT: ${assessment || 'N/A'}
PLAN: ${plan || 'N/A'}
DX CODES: ${dxCodes ? (typeof dxCodes === 'string' ? dxCodes : dxCodes.map(d => d.code || d).join(', ')) : 'N/A'}
CPT CODES: ${cptCodes ? (typeof cptCodes === 'string' ? cptCodes : cptCodes.map(d => d.code || d).join(', ')) : 'N/A'}
`;

    // Run 3 agents in parallel
    const [agent1, agent2, agent3] = await Promise.all([
      // Agent 1: Medical Accuracy
      openai.chat.completions.create({
        model: 'gpt-4o-mini',
        temperature: 0,
        messages: [
          { role: 'system', content: 'You are a medical accuracy reviewer. Check for contradictions, missing critical information, or clinically implausible statements. Return ONLY JSON: {"score": 0-100, "issues": [{"severity": "high|medium|low", "description": "..."}], "summary": "1 sentence"}' },
          { role: 'user', content: `Review this SOAP note for medical accuracy:\n${noteText}` }
        ]
      }),
      // Agent 2: Completeness
      openai.chat.completions.create({
        model: 'gpt-4o-mini',
        temperature: 0,
        messages: [
          { role: 'system', content: 'You are a medical documentation completeness reviewer. Check for missing required elements: chief complaint, HPI, exam findings, assessment, plan. Return ONLY JSON: {"score": 0-100, "missing": [{"field": "...", "importance": "high|medium"}], "summary": "1 sentence"}' },
          { role: 'user', content: `Check this SOAP note for completeness:\n${noteText}` }
        ]
      }),
      // Agent 3: Coding Accuracy
      openai.chat.completions.create({
        model: 'gpt-4o-mini',
        temperature: 0,
        messages: [
          { role: 'system', content: 'You are a medical coding reviewer. Check if ICD-10 codes match the diagnosis and if CPT codes match the visit complexity. Return ONLY JSON: {"score": 0-100, "codeIssues": [{"code": "...", "issue": "..."}], "summary": "1 sentence"}' },
          { role: 'user', content: `Review coding for this SOAP note:\n${noteText}` }
        ]
      }),
    ]);

    const parseJson = (content) => {
      try {
        return JSON.parse(content.replace(/```json/g, '').replace(/```/g, '').trim());
      } catch {
        return { score: 0, issues: [], summary: 'Parse error' };
      }
    };

    const result1 = parseJson(agent1.choices[0].message.content);
    const result2 = parseJson(agent2.choices[0].message.content);
    const result3 = parseJson(agent3.choices[0].message.content);

    const allIssues = [
      ...(result1.issues || []).map(i => ({ ...i, agent: 'accuracy' })),
      ...(result2.missing || []).map(m => ({ severity: m.importance, description: `Missing: ${m.field}`, agent: 'completeness' })),
      ...(result3.codeIssues || []).map(c => ({ severity: 'medium', description: `${c.code}: ${c.issue}`, agent: 'coding' })),
    ];

    const overallScore = Math.round((result1.score + result2.score + result3.score) / 3);

    res.json({
      response: true,
      overallScore,
      agents: {
        accuracy: result1,
        completeness: result2,
        coding: result3,
      },
      issues: allIssues,
      pass: overallScore >= 70,
    });
  } catch (e) {
    console.error('Quality check error:', e);
    res.status(500).json({ response: false, msg: e.message });
  }
});

// ===== Translate Spanish/Creole to English =====
const translateToEnglish = asyncHandler(async (req, res) => {
  try {
    const { text, sourceLang } = req.body;
    if (!text) return res.status(400).json({ response: false, msg: 'Text required' });

    // If already English, return as-is
    if (sourceLang === 'en') return res.json({ response: true, translated: text, detected: 'en' });

    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0,
      messages: [
        { role: 'system', content: 'Translate the following text to English. Preserve medical terminology. Return ONLY the translated text, no explanations.' },
        { role: 'user', content: text }
      ]
    });

    const translated = response.choices[0].message.content.trim();
    res.json({ response: true, translated, detected: sourceLang || 'es' });
  } catch (e) {
    console.error('Translation error:', e);
    res.status(500).json({ response: false, msg: e.message });
  }
});

// ===== AI Command Interpreter =====
const interpretCommand = asyncHandler(async (req, res) => {
  try {
    const { text, availableButtons } = req.body;
    if (!text) return res.status(400).json({ response: false, msg: 'Text required' });

    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: `You interpret voice commands for a medical EHR app. The user said: "${text}".
Available buttons/links on current page: ${(availableButtons || []).join(', ')}

Return ONLY JSON:
{
  "action": "navigate|click|search|create|translate|unknown",
  "target": "exact button text to click, or page name, or patient name",
  "page": "route path if navigation",
  "message": "confirmation message"
}`
        },
      ]
    });

    const content = response.choices[0].message.content.replace(/```json/g, '').replace(/```/g, '').trim();
    res.json({ response: true, interpretation: JSON.parse(content) });
  } catch (e) {
    res.status(500).json({ response: false, msg: e.message });
  }
});


const VOICE_ROUTES = [
  { path: '/', label: 'Home / Dashboard' },
  { path: '/Dashboard', label: 'Dashboard' },
  { path: '/Patient', label: 'Patients list' },
  { path: '/TodayPatients', label: "Today's patients" },
  { path: '/AppointmentSelection', label: 'Calendar / appointments' },
  { path: '/Appointment', label: 'Create appointment' },
  { path: '/AppointmentStatus', label: 'Change appointment status' },
  { path: '/ConsultationHub', label: 'Visit Hub (calendar + intake + AI notes)' },
  { path: '/AimsAssistant', label: 'AIMS Assistant (AI chat)' },
  { path: '/registerPatient/', label: 'Voice Intake / register new patient' },
  { path: '/Invoice', label: 'Invoices / billing' },
  { path: '/Settings', label: 'Settings' },
  { path: '/Help', label: 'Help' },
  { path: '/Admin/NoteTypes', label: 'Note templates' },
  { path: '/LabResults/', label: 'Lab results (needs an open patient)' },
];

// @route POST /api/post/voiceAssistant
// Full-site voice assistant: LLM picks intent, server resolves DB lookups.
const voiceAssistant = asyncHandler(async (req, res) => {
  try {
    const { text, path } = req.body || {};
    if (!text || !String(text).trim()) return res.status(400).json({ action: 'unknown', message: '' });
    const routesJson = JSON.stringify(VOICE_ROUTES);
    const r = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: 'You are the voice assistant for the AIMS medical practice app. The user speaks a request; decide the intent.\n' +
            'Pages available: ' + routesJson + '\n' +
            'If the user asks to find/open/search a patient by name, action="patient" and put the patient name in query.\n' +
            'If the user asks about appointments or schedule for a day, action="appointments" and put the day in query ("today", "tomorrow", or a date).\n' +
            'Otherwise action="navigate" and put the best matching path (exact path string from the list) in path, or action="unknown" if nothing fits.\n' +
            'Return ONLY JSON: {"action":"navigate|patient|appointments|unknown","path":"","query":"","message":"short spoken confirmation"}',
        },
        { role: 'user', content: 'User said: "' + String(text).trim() + '". Current page: ' + (path || '') },
      ],
    });
    const raw = (r.choices[0].message.content || '').replace(/```json/g, '').replace(/```/g, '').trim();
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
    if (!parsed) return res.json({ action: 'unknown', message: '' });
    if (parsed.action === 'patient') {
      const q = String(parsed.query || text || '').replace(/\b(find|search|look for|open|show me|get|patient|the)\b/gi, ' ').replace(/\s+/g, ' ').trim();
      const toks = q.split(/\s+/).filter(Boolean).slice(0, 3);
      const escaped = toks.map((tk) => tk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const caller = await User.findById(req.user).select('admin').lean();
      const scope = caller && caller.admin ? {} : { doc_id: req.user };
      let list = [];
      if (escaped.length) {
        list = await Patient.find({ ...scope, $and: escaped.map((tk) => ({ fullName: { $regex: tk, $options: 'i' } })) }).limit(5).lean();
      }
      if (!list.length && escaped.length) {
        list = await Patient.find({ ...scope, fullName: { $regex: escaped[0], $options: 'i' } }).limit(5).lean();
      }
      if (list.length) {
        const p0 = list[0];
        const seen = new Set(); const others = list.slice(1, 5).filter((p) => !seen.has(p.fullName) && seen.add(p.fullName)).slice(0, 2);
        const alt = others.length ? '. Also: ' + others.map((p) => p.fullName).join(', ') : '';
        return res.json({ action: 'openPatient', patientId: p0._id, name: p0.fullName, message: 'Opening ' + p0.fullName + alt });
      }
      return res.json({ action: 'unknown', message: 'No patient found for ' + q });
    }
    if (parsed.action === 'appointments') {
      const now = new Date();
      const tz = process.env.CLINIC_TZ || 'America/New_York';
      const df = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
      let d = df.format(now);
      const q = String(parsed.query || '').toLowerCase();
      if (q.includes('tomorrow') || q.includes('manana')) d = df.format(new Date(now.getTime() + 864e5));
      const caller = await User.findById(req.user).select('admin').lean();
      const apptScope = caller && caller.admin ? {} : { doctorID: req.user };
      const found = await Appointment.find({ ...apptScope, status: { $in: ['Scheduled', 'Pending', 'Complete'] }, time: { $regex: '^' + d, $options: 'i' } }).sort({ time: 1 }).lean();
      if (found.length) {
        const names = found.slice(0, 5).map((a) => a.name || a.fullName).filter(Boolean).join(', ');
        return res.json({ action: 'appointments', date: d, count: found.length, message: found.length + ' appointments on ' + d + '. ' + names });
      }
      return res.json({ action: 'appointments', date: d, count: 0, message: 'No appointments on ' + d });
    }
    if (parsed.action === 'navigate' && parsed.path) return res.json({ action: 'navigate', path: parsed.path, message: parsed.message || '' });
    return res.json({ action: 'unknown', message: parsed.message || '' });
  } catch (e) {
    console.error('voiceAssistant:', e && e.message);
    return res.status(500).json({ action: 'unknown', message: '' });
  }
});

// --- Scribe note generation helpers (added 2026-09-30) ---
// Model is env-configurable so a faster model can be A/B tested without a code change:
//   export AIMS_SCRIBE_MODEL=... ; pm2 restart aims-backend --update-env
const SCRIBE_MODEL = process.env.AIMS_SCRIBE_MODEL || 'gpt-4o-mini';

const normKey = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
// The model occasionally drifts on key names (e.g. "HPI" instead of the full label) — map back.
const NOTE_KEY_ALIASES = {
  chiefcomplaint: ['cc', 'complaint', 'chiefcomplaints', 'reasonforvisit', 'presentingcomplaint'],
  historyofpresentillnesshpi: ['hpi', 'historyofpresentillness', 'presentillness'],
  pastmedicalhistorypmh: ['pmh', 'pastmedicalhistory'],
  physicalexamination: ['physicalexam', 'exam'],
  medicalrationale: ['rationale', 'clinicalrationale', 'medicalnecessity'],
  performedtodaypresent: ['performedtoday', 'performed'],
  plannedfuturenotyetdone: ['plannedfuture', 'planned', 'future'],
  medications: ['meds', 'medication'],
  allergies: ['allergy'],
  summary: ['summary', 'clinicalsummary', 'impression', 'summaryofvisit'],
};
// Find the parsed value for an expected key: exact/alias first, then containment
// (skipping parsed keys that another section already claimed — never duplicate content).
function pickParsed(parsed, key, used) {
  if (!parsed || typeof parsed !== 'object') return null;
  const kn = normKey(key);
  const aliases = [kn].concat((NOTE_KEY_ALIASES[kn] || []).map(normKey));
  const keys = Object.keys(parsed);
  for (const pk of keys) if (aliases.indexOf(normKey(pk)) >= 0) return { v: parsed[pk], k: pk };
  if (parsed[key] != null) return { v: parsed[key], k: key };
  const usedSet = used || {};
  for (const pk of keys) {
    if (usedSet[pk]) continue;
    const pn = normKey(pk);
    if (pn.length >= 4 && kn.length >= 4 && (pn.indexOf(kn) === 0 || kn.indexOf(pn) === 0)) return { v: parsed[pk], k: pk };
  }
  return null;
}
// The model sometimes returns nested objects/arrays for a section (e.g. Objective {Vitals: ...}).
// Textareas and exports need plain strings — flatten deterministically instead of "[object Object]".
function toTextVal(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map(toTextVal).filter(Boolean).join('\n');
  if (typeof v === 'object') return Object.keys(v).map((k) => String(k).replace(/[_-]+/g, ' ').trim() + ': ' + toTextVal(v[k])).filter(Boolean).join('\n');
  return String(v);
}

// @route POST /api/post/generateReportFromAudioFile
// Quick (Copy-and-Paste / audio upload) report flow.
// Frontend posts FormData: text|file, type: "text"|"upload", practice.
// Expects: {success, code, data:{Subjective,Objective,Assessment,Plan,Medications,...}, Ros, original}
const generateReportFromAudioFile = asyncHandler(async (req, res) => {
  const { text, type, patientId } = req.body || {};
  let transcript = type === 'upload' ? null : text;
  if (type === 'upload' && req.file) {
    const r = await speechToText(req.file).catch((e) => ({ response: false, msg: e && e.message }));
    if (!r || r.response === false) {
      return res.status(400).json({ success: false, msg: (r && r.msg) || 'transcription failed' });
    }
    transcript = r.msg;
  }
  if (!transcript || !String(transcript).trim()) {
    return res.status(400).json({ success: false, msg: 'No consultation text provided' });
  }
  // Full response contract the deployed frontend expects (minified bundle reads all of these):
  const ROS_SYS = ['Constitutional', 'Eyes', 'ENT', 'Cardiovascular', 'Respiratory', 'Gastrointestinal',
                   'Genitourinary', 'Musculoskeletal', 'Skin', 'Neurological', 'Psychiatric'];
  const rosObj = {};
  ROS_SYS.forEach(k => { rosObj[k] = { type: 'Not discussed', description: 'Not discussed during the consultation.' }; });
  const blank = () => ({
    Subjective: '', Objective: '', Assessment: '', Plan: '', Medications: '', Allergies: '', SUMMARY: '',
    'History of Present Illness (HPI)': '', 'Past Medical History (PMH)': '', 'Chief Complaint': '',
    'Physical Examination': '', Constitutional: rosObj,
    'Medical Rationale': '', 'Performed Today (present)': '', 'Planned / Future (not yet done)': '',
  });
  try {
    const __t0 = Date.now();
    // Same-patient carry-forward: the last 3 visits feed the note pass so the new
    // consultation is written with full chart context (historyUsed reports the count).
    let historyContext = '';
    let historyUsed = 0;
    if (patientId) {
      try {
        const previousVisits = await Visit.find({ pId: patientId })
          .sort({ createdAt: -1 })
          .limit(3)
          .select('soapNotesSummary subjective objective Assessment Plan dxCodes cptCodes date');
        historyUsed = previousVisits ? previousVisits.length : 0;
        if (historyUsed) {
          historyContext = 'PREVIOUS VISIT HISTORY for this patient — use it to understand context, track progress and avoid contradictions; never copy old findings into today\'s note unless re-stated in the transcript:\n';
          previousVisits.forEach((v, i) => {
            historyContext += `\n--- Visit ${i + 1} (${v.date || 'unknown date'}) ---\n`;
            if (v.soapNotesSummary) historyContext += `Summary: ${v.soapNotesSummary}\n`;
            if (v.subjective) historyContext += `Subjective: ${v.subjective}\n`;
            if (v.objective) historyContext += `Objective: ${v.objective}\n`;
            if (v.Assessment) historyContext += `Assessment: ${v.Assessment}\n`;
            if (v.Plan) historyContext += `Plan: ${v.Plan}\n`;
            if (v.dxCodes && v.dxCodes.length) historyContext += `DX Codes: ${v.dxCodes.map(d => d.code || d).join(', ')}\n`;
          });
        }
      } catch (e) { console.error('[scribe-gen] history fetch failed:', e.message); }
    }
    const __template = readNoteTemplate();
    const NOTE_KEYS_HINT = 'Subjective, Objective, Assessment, "Medical Rationale", Plan, Medications, Allergies, SUMMARY, "History of Present Illness (HPI)", "Past Medical History (PMH)", "Chief Complaint", "Physical Examination", "Performed Today (present)", "Planned / Future (not yet done)"';
    const notePrompt = 'You are an expert medical scribe for a chiropractic clinic. Convert the consultation transcript into ONE comprehensive clinical note covering the full scope of practice for any visit type (initial exam, follow-up, re-evaluation). Return ONLY valid JSON with keys: ' + NOTE_KEYS_HINT + '. Fill every key with the relevant content from the transcript; use "" ONLY when truly not discussed. If family medical history is stated (parents, siblings — e.g. heart attack, diabetes), include it under "Past Medical History (PMH)" prefixed "Family history:"; never omit it. "Medical Rationale" must state the clinical reasoning and medical necessity justifying the Assessment and Plan (why this diagnosis, why this treatment, why medically necessary), based only on the transcript. Also include "ros": an object with keys Constitutional, Eyes, ENT, Cardiovascular, Respiratory, Gastrointestinal, Genitourinary, Musculoskeletal, Skin, Neurological, Psychiatric — each {"type":"Discussed" or "Not discussed","description":"findings for that system"}. Mark a system "Discussed" whenever ANY symptom, history or examination finding for it appears ANYWHERE in the transcript (for example any spinal, joint, muscle or range-of-motion finding makes Musculoskeletal "Discussed"); otherwise description = \'Not discussed during the consultation.\'. Also include: "rangeOfMotion" as an array of {"region","movement","measured","painElicited"} for dictated range-of-motion measurements, and "personalInjuryDossier" as an object for motor-vehicle/slip-and-fall/work injuries if mentioned (accidentRelated, dateOfInjury, mechanismOfInjury{accidentType,impactVelocityMph,patientPosition,seatbeltWorn,airbagDeployed,vehicleDamageSeverity,narrative}, adlDeficits[{activity,severity,baselineVsCurrent}], causationStatement{attestationText,confidenceLevel}); personalInjuryDossier null and rangeOfMotion [] when absent. Only document what the transcript supports — never invent findings. Every value of the main note keys must be a plain string (never a nested object or array). PRESENT vs FUTURE (critical): "Performed Today (present)" holds ONLY what was actually done, ordered or performed during THIS encounter (specific regions adjusted, techniques, modalities, exercises, education, tests done today). "Planned / Future (not yet done)" holds everything the provider plans, orders, refers or recommends for a LATER date (future visits, imaging/studies, labs, referrals, therapy courses, re-exam interval, what to do if not improving) — including anything phrased as will, want to, next time or in the future. NEVER record a planned or future item as if it were performed today, and NEVER leave a performed item only in the plan.\n\nCLINICIAN NOTE TEMPLATE (follow its structure, scope and voice exactly; it is the provider\'s documentation standard):\n' + __template;
    const billPrompt = 'You are a certified professional medical coder and clinical safety reviewer for a chiropractic clinic (billing & safety pass). From the consultation transcript return ONLY valid JSON with: "dxCodes": array of {"code":"ICD-10 code (e.g. M54.6)","description":"full description","primary":true or false} — every diagnosis supported by the transcript, most specific first, including comorbidities that affect care (e.g. I10). "cptCodes": array of {"code":"CPT code","description":"full description","units":1} — codes supported by what was actually performed AND documented this visit: 98940 (1-2 spinal regions), 98941 (3-4 regions), 98942 (5 regions), 98943 (extraspinal), 97110 (therapeutic exercise), 97140 (manual therapy), 97014 (EMS), E/M 99213-99215 when supported; if the transcript supports a higher code than the documentation proves, still code what is proven and note the gap in complianceNotes. "prescriptions": array of {"medication":"drug name","dosage":"e.g. 600 mg","frequency":"e.g. every 8 hours as needed","duration":"e.g. 5 days","instructions":"patient sig — how to take it, e.g. take with food","refills":0} — EVERY medication actually prescribed, ordered or recommended in the consultation (common: ibuprofen, naproxen, cyclobenzaprine, acetaminophen, muscle relaxants). Empty array ONLY if no medication was mentioned. "redFlags": array of {"severity":"critical" or "warning" or "caution","category":"cardiovascular|neurological|infectious|trauma|psychiatric|other","description":"what was found OR what is missing from the documentation that is necessary to support or exclude the diagnosis","recommendation":"what the provider should ask, examine or document next"} — include both true clinical red flags (cauda equina signs, fracture risk, cancer/ infection screens, progressive neuro deficits) AND documentation gaps the provider must close for the diagnosis (e.g. missing vitals, no outcome measures, no neuro screen when indicated). "complianceNotes": array of billing-compliance notes. "confidence":"high|medium|low". "safeToTreat": true or false. RULES: include a "caution" redFlags entry for EVERY important documentation gap (missing vitals, missing outcome measures such as pain scale/ROM baseline, missing neurological or orthopedic screening when indicated, missing consent for manipulation, no follow-up plan) and a "warning"/"critical" entry for every true clinical red flag present in the transcript; return redFlags [] ONLY when the documentation is complete and no clinical concern exists.';
    const gapPrompt = 'You are a clinical care-gap and safety reviewer for a chiropractic clinic (doctor review pass — runs BEFORE the provider signs). From the consultation transcript return ONLY valid JSON with "gapItems": an array of {"category":"red_flag"|"missing_question"|"missing_therapy"|"missing_testing"|"missing_referral"|"other","severity":"critical"|"warning"|"caution","description":"what is missing, unclear or concerning","recommendation":"the specific question to ask, therapy to consider, test to order, referral to make or action to take"}. Cover ALL of: red_flag — clinical red flags a clinician must exclude for these findings (e.g. cauda equina, fracture, infection, malignancy, progressive neuro deficit) AND documentation needed to exclude them; missing_question — history/exam questions the provider did NOT ask but should have for this presentation; missing_therapy — therapies (adjustment, modalities, exercise, medication) that could be indicated but were not performed, prescribed or planned; missing_testing — imaging or labs not ordered that may be indicated; missing_referral — referrals not made that may be indicated (specialist, imaging, PT); other — any other documentation or care gap. Include ONLY items a reasonable clinician would want flagged for THIS specific encounter — never generic filler. Order: red_flag first, then by clinical importance. Return "gapItems": [] only if truly nothing is missing.';
    let [noteCall, billCall, gapCall] = await Promise.all([
      openai.chat.completions.create({
        model: SCRIBE_MODEL,
        messages: [{ role: 'user', content: notePrompt + (historyContext ? '\n\n' + historyContext : '') + '\n\nTranscript:\n' + transcript }],
        response_format: { type: 'json_object' },
      }),
      openai.chat.completions.create({
        model: SCRIBE_MODEL,
        temperature: 0,
        messages: [{ role: 'user', content: billPrompt + '\n\nTranscript:\n' + transcript }],
        response_format: { type: 'json_object' },
      }),
      openai.chat.completions.create({
        model: SCRIBE_MODEL,
        temperature: 0,
        messages: [{ role: 'user', content: gapPrompt + '\n\nTranscript:\n' + transcript }],
        response_format: { type: 'json_object' },
      }),
    ]);
    let parsed = {}, bill = {}, gap = {};
    // The note JSON is the critical payload: if it does not parse (e.g. truncated output),
    // the whole note would silently come back empty — retry once before giving up.
    try { parsed = JSON.parse(noteCall.choices[0].message.content); }
    catch (e) {
      console.error('[scribe-gen] note JSON parse failed, retrying:', e.message);
      try {
        noteCall = await openai.chat.completions.create({
          model: SCRIBE_MODEL,
          temperature: 0,
          messages: [{ role: 'user', content: notePrompt + (historyContext ? '\n\n' + historyContext : '') + '\n\nTranscript:\n' + transcript + '\n\nReturn ONLY the JSON object.' }],
          response_format: { type: 'json_object' },
        });
        parsed = JSON.parse(noteCall.choices[0].message.content);
        console.log('[scribe-gen] note JSON retry OK');
      } catch (e2) { console.error('[scribe-gen] note JSON retry failed:', e2.message); }
    }
    try { bill = JSON.parse(billCall.choices[0].message.content); } catch {}
    try { gap = JSON.parse(gapCall.choices[0].message.content); } catch {}
    const data = blank();
    // Tolerant fill: exact/alias/containment key matching + object/array -> readable text,
    // so a near-miss key or a nested value can never leave a note section silently empty.
    const missing = [];
    const usedKeys = {};
    Object.keys(data).forEach((k) => {
      if (k === 'Constitutional') return; // built from ros below
      const hit = pickParsed(parsed, k, usedKeys);
      if (hit) { data[k] = toTextVal(hit.v); usedKeys[hit.k] = true; }
      if (!String(data[k] == null ? '' : data[k]).trim()) missing.push(k);
    });
    const rosFinal = {};
    ROS_SYS.forEach(k => {
      const v = parsed.ros && parsed.ros[k];
      if (v && typeof v === 'object' && typeof v.description === 'string' && v.description.trim() && v.description.trim().toLowerCase() !== 'not discussed during the consultation.') {
        rosFinal[k] = { type: (String(v.type || '').toLowerCase().includes('discuss') && !String(v.type || '').toLowerCase().includes('not') ? 'Discussed' : 'Discussed'), description: v.description };
      } else {
        rosFinal[k] = rosObj[k];
      }
    });
    data.Constitutional = rosFinal;
    // Additive clinical-moat payloads (undefined-safe)
    data.rangeOfMotion = Array.isArray(parsed.rangeOfMotion) ? parsed.rangeOfMotion : [];
    data.personalInjuryDossier = parsed.personalInjuryDossier || null;
    const pDx = Array.isArray(bill.dxCodes) ? bill.dxCodes.filter(x => x && x.code).slice(0, 25) : [];
    const pCpt = Array.isArray(bill.cptCodes) ? bill.cptCodes.filter(x => x && x.code).slice(0, 25) : [];
    const pRx = Array.isArray(bill.prescriptions) ? bill.prescriptions.filter(x => x && x.medication).slice(0, 25) : [];
    const pRf = Array.isArray(bill.redFlags) ? bill.redFlags.slice(0, 25) : [];
    const pGap = Array.isArray(gap.gapItems) ? gap.gapItems.filter(x => x && x.description).slice(0, 30) : [];
    data.prescriptions = pRx;
    data.redFlags = pRf;
    data.clinicalReview = pGap;
    // Ops telemetry: wall time + tokens + which sections came back empty (visible in pm2 logs).
    try {
      const uu = (c) => (c && c.usage) ? (c.usage.prompt_tokens + '+' + c.usage.completion_tokens) : '?';
      console.log('[scribe-gen]', (Date.now() - __t0) + 'ms', 'model=' + SCRIBE_MODEL,
        'input_chars=' + String(transcript).length,
        'tokens=' + uu(noteCall) + '|' + uu(billCall) + '|' + uu(gapCall),
        'missing=' + JSON.stringify(missing), 'historyUsed=' + historyUsed);
    } catch (e) {}
    return res.json({ success: true, historyUsed, code: { 'ICD-10 Codes': pDx, 'CPT Codes': pCpt }, data, Ros: rosFinal, original: transcript, prescriptions: pRx, redFlags: pRf, clinicalReview: pGap, billing: { complianceNotes: Array.isArray(bill.complianceNotes) ? bill.complianceNotes : [], confidence: bill.confidence || null, safeToTreat: (bill.safeToTreat !== false) } });
  } catch (e) {
    console.error('generateReportFromAudioFile error:', e.message);
    return res.status(500).json({ success: false, msg: (e && e.message) || 'generation failed' });
  }
});


// Patient self-intake: free-order voice/text -> structured createPatient fields
const extractIntakeEntities = asyncHandler(async (req, res) => {
  const { text } = req.body || {};
  if (!text || !String(text).trim()) return res.status(400).json({ success: false, msg: 'No text provided' });
  const fields = "fullName,dateOfBirth(YYYY-MM-DD),gender(Male/Female/Other),phoneNumber,email,address,occupation,medications,allergies,chronicConditions,pastSurgeries,familyMedicalHistory,primaryCarePhysician,visitReason,symptomDescription,symptomDuration,symptomSeverity,symptomTriggers,painScale(0-10),painLocation,insuranceProvider,insurancePolicyNumber,policyHolderName,groupNumber,secondaryInsurance,smoking,alcohol,exerciseAndDiet,livingArrangement,recentHealthChanges,emergencyContactName,emergencyContactRelationship,emergencyContactPhoneNumber";
  try {
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You extract patient intake information from spoken or written free-form text given in ANY order. Return ONLY a JSON object whose keys are field names from this list: ' + fields + '. Set a key ONLY if the text clearly provides it; omit keys not mentioned. Normalize dates to YYYY-MM-DD, phone numbers to digits only.' },
        { role: 'user', content: String(text).slice(0, 4000) }
      ]
    });
    let data = {};
    try { data = JSON.parse(completion.choices[0].message.content); } catch {}
    Object.keys(data).forEach(k => { if (data[k] === 'null' || data[k] === null) delete data[k]; });
    return res.json({ success: true, data });
  } catch (e) {
    return res.status(500).json({ success: false, msg: (e && e.message) || 'extraction failed' });
  }
});

// POST /api/post/preSignAudit — the SAME billing audit createVisit runs, but BEFORE signing.
// The provider must see the pre-billing findings while they can still fix the note; the
// audit that runs at save time stays authoritative (this is a preview, not a substitute).
const preSignAudit = asyncHandler(async (req, res) => {
  try {
    const { objective, physicalExamination, rangeOfMotion, cptCodes, icdCodes } = req.body || {};
    const auditResults = auditChiropracticBilling({ objective, physicalExamination, rangeOfMotion, cptCodes, icdCodes });
    return res.json({ response: true, auditResults });
  } catch (e) {
    return res.status(500).json({ response: false, msg: (e && e.message) || 'audit failed' });
  }
});

module.exports = {
    extractIntakeEntities,
    patientDataToSummary,
    speechToTextForm,
    speechToTextFormWithOcr,
    extractSummary,
    extractPatientDataFromImage,
    downloadNoteAsAudio,
    validateRedFlags,
    suggestTreatment,
    extractDxCptCodes,
    generateNoteWithHistory,
    runQualityCheck,
    translateToEnglish,
    interpretCommand,
    voiceAssistant,
    generateReportFromAudioFile,
    getNoteTemplate,
    saveNoteTemplate,
    preSignAudit,
  translateNote,
};
