
// app/page.tsx


import type { Metadata } from 'next';
import Header from '../components/header';
// import Header3 from '../components/header3';
// import Layout from '../components/layout';
// import Layout2 from '../components/layout2';
// import EnrollPage from '../components/enroll';
// import Team from '../components/team';
// import Testimonial from '../components/testimonial';
// import Layout3 from '../components/layout3';
// import ProductCarousel from '../components/offerings';
import FAQs from '../components/faq';
// import ContactForm from '../components/contactform';
// import Header2 from '../components/header2';
import WellnessLandingPage2 from '../components/video2';

export const metadata: Metadata = {
  title: 'About Us',
  description:
    'Learn about Celestials Healing, our mission, holistic offerings in Reiki, Astrology, and Yoga, and answers to frequently asked questions.',
};




export default function Home() {
  return (
    <div>
     
       <Header /> 

     
      
       {/* <Layout /> 
   
       <EnrollPage /> */}
       <WellnessLandingPage2 />
      {/* <Team /> */}
       
      {/* <Testimonial />
      <Layout3 /> */}
       <FAQs />  
     
    </div>
  );
}
