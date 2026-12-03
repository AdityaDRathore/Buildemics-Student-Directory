import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

interface DemoProjectSeed {
  title: string;
  description: string;
  projectUrl: string | null;
  category: string;
  technologies: string[];
}

interface DemoResearchSeed {
  title: string;
  organization: string;
  description: string;
  duration: string | null;
}

interface DemoStudentSeed {
  email: string;
  slug: string;
  fullName: string;
  headline: string;
  bio: string;
  schoolName: string;
  grade: string;
  location: string;
  skills: string[];
  subjects: string[];
  researchInterests: string[];
  researchExperience: DemoResearchSeed[];
  publicLinks: {
    github?: string | null;
    linkedin?: string | null;
    portfolio?: string | null;
    website?: string | null;
  };
  isResearcher: boolean;
  showSchool: boolean;
  showGrade: boolean;
  showLocation: boolean;
  projects: DemoProjectSeed[];
}

const DEMO_CONSENT_DATE = new Date("2026-11-15T10:00:00Z");

const DEMO_STUDENTS: DemoStudentSeed[] = [
  {
    email: "aarav.mehta.demo@buildemics.org",
    slug: "aarav-mehta",
    fullName: "Aarav Mehta",
    headline: "Grade 12 student researching uncertainty estimation in medical image classifiers",
    bio: "Grade 12 student exploring calibrated machine learning models for low-resource diagnostic screening. Completed a mentored Buildemics study comparing conformal prediction intervals on chest radiograph benchmarks.",
    schoolName: "Oakridge Preparatory Academy",
    grade: "Grade 12",
    location: "Bengaluru, India",
    skills: ["Python", "PyTorch", "Scikit-learn", "Statistics", "Data Visualization"],
    subjects: ["AI/ML", "Computer Science", "Mathematics"],
    researchInterests: ["Uncertainty Quantification", "Clinical AI", "Conformal Prediction"],
    researchExperience: [
      {
        title: "Buildemics Mentored Research Fellow",
        organization: "Buildemics Research Cohort",
        description:
          "Evaluated temperature scaling and split-conformal prediction on open-source radiograph classification datasets with a PhD mentor.",
        duration: "Jun 2026 – Sep 2026",
      },
    ],
    publicLinks: {
      github: "https://github.com/buildemics-demo-aarav",
      portfolio: "https://example.org/students/aarav-mehta",
    },
    isResearcher: true,
    showSchool: true,
    showGrade: true,
    showLocation: true,
    projects: [
      {
        title: "Conformal Radiograph Triage",
        description:
          "Benchmark pipeline measuring prediction set size and coverage guarantees across imbalanced thoracic imaging classes.",
        projectUrl: "https://github.com/buildemics-demo-aarav/conformal-triage",
        category: "AI/ML",
        technologies: ["Python", "PyTorch", "NumPy"],
      },
      {
        title: "Calibration Drift Explorer",
        description:
          "Interactive notebook and reliability-diagram script for inspecting expected calibration error under synthetic label noise.",
        projectUrl: null,
        category: "AI/ML",
        technologies: ["Python", "Matplotlib", "Scikit-learn"],
      },
    ],
  },
  {
    email: "maya.lin.demo@buildemics.org",
    slug: "maya-lin",
    fullName: "Maya Lin",
    headline: "Grade 11 student studying low-cost biosand filtration and urban runoff quality",
    bio: "Grade 11 student investigating water quality remediation using locally sourced biochar and layered sand filtration columns. Focused on repeatable spectrophotometric turbidity and nitrate measurements.",
    schoolName: "Pacific Crest High School",
    grade: "Grade 11",
    location: "Seattle, WA",
    skills: ["Water Quality Testing", "R", "Spectrophotometry", "Field Sampling", "Excel"],
    subjects: ["Environmental Science", "Chemistry"],
    researchInterests: ["Biochar Filtration", "Urban Stormwater", "Hydrology"],
    researchExperience: [
      {
        title: "Buildemics Environmental Research Mentee",
        organization: "Buildemics Research Cohort",
        description:
          "Designed a controlled 8-week column filtration experiment testing rice-husk biochar ratios on synthetic stormwater samples.",
        duration: "May 2026 – Aug 2026",
      },
    ],
    publicLinks: {
      website: "https://example.org/students/maya-lin",
    },
    isResearcher: true,
    showSchool: true,
    showGrade: true,
    showLocation: true,
    projects: [
      {
        title: "Biochar Stormwater Column Study",
        description:
          "Measured nitrate and turbidity reduction across four sand-biochar media ratios using a classroom spectrophotometer.",
        projectUrl: "https://example.org/projects/biochar-stormwater",
        category: "Environmental Science",
        technologies: ["R", "Spectrophotometry", "GIS"],
      },
    ],
  },
  {
    email: "tomas.vega.demo@buildemics.org",
    slug: "tomas-vega",
    fullName: "Tomas Vega",
    headline: "Grade 12 student analyzing RNA-seq differential expression in drought-stressed crops",
    bio: "Grade 12 student working at the intersection of transcriptomics and reproducible bioinformatics workflows. Built open-source scripts to inspect gene co-expression modules in publicly archived plant datasets.",
    schoolName: "Northview Magnet High School",
    grade: "Grade 12",
    location: "Austin, TX",
    skills: ["Python", "R", "Bioconductor", "DESeq2", "Bash"],
    subjects: ["Computational Biology", "Biology", "Computer Science"],
    researchInterests: ["Plant Transcriptomics", "Gene Regulatory Networks", "Bioinformatics"],
    researchExperience: [
      {
        title: "Buildemics Computational Biology Researcher",
        organization: "Buildemics Research Cohort",
        description:
          "Re-analyzed public GEO Arabidopsis drought stress RNA-seq cohorts to compare normalization methods and pathway enrichment stability.",
        duration: "Jul 2026 – Oct 2026",
      },
    ],
    publicLinks: {
      github: "https://github.com/buildemics-demo-tomas",
      linkedin: "https://linkedin.com/in/buildemics-demo-tomas",
    },
    isResearcher: true,
    showSchool: true,
    showGrade: true,
    showLocation: false,
    projects: [
      {
        title: "DroughtCoExpress",
        description:
          "Reproducible R and Python pipeline identifying conserved stress-response gene clusters across three public plant GEO studies.",
        projectUrl: "https://github.com/buildemics-demo-tomas/drought-coexpress",
        category: "Computational Biology",
        technologies: ["R", "DESeq2", "Python"],
      },
      {
        title: "FASTA Quality Audit CLI",
        description:
          "Lightweight command-line tool summarizing GC content, read length distributions, and adapter contamination.",
        projectUrl: null,
        category: "Computational Biology",
        technologies: ["Python", "Biopython"],
      },
    ],
  },
  {
    email: "claire.dubois.demo@buildemics.org",
    slug: "claire-dubois",
    fullName: "Claire Dubois",
    headline: "Grade 11 student modeling acoustic resonance in simple musical waveguides",
    bio: "Grade 11 student interested in experimental acoustics, wave mechanics, and numerical PDE solvers. Documents tabletop measurement setups and finite-difference simulations.",
    schoolName: "Lycee Horizon International",
    grade: "Grade 11",
    location: "Montreal, Canada",
    skills: ["Python", "SciPy", "Fourier Analysis", "LaTeX", "Oscilloscope Lab"],
    subjects: ["Physics", "Mathematics"],
    researchInterests: ["Acoustics", "Wave Propagation", "Experimental Mechanics"],
    researchExperience: [
      {
        title: "School Physics Lab Assistant",
        organization: "Lycee Horizon Physics Club",
        description:
          "Maintained microphone array calibration tools and helped peers run FFT harmonic analysis experiments.",
        duration: "Sep 2025 – Present",
      },
    ],
    publicLinks: {
      github: "https://github.com/buildemics-demo-claire",
    },
    isResearcher: false,
    showSchool: true,
    showGrade: true,
    showLocation: true,
    projects: [
      {
        title: "1D Acoustic Tube Solver",
        description:
          "Finite-difference time-domain simulator comparing theoretical resonant frequencies against PVC pipe microphone recordings.",
        projectUrl: "https://github.com/buildemics-demo-claire/acoustic-tube-fdtd",
        category: "Physics",
        technologies: ["Python", "NumPy", "SciPy"],
      },
    ],
  },
  {
    email: "kenji.takahashi.demo@buildemics.org",
    slug: "kenji-takahashi",
    fullName: "Kenji Takahashi",
    headline: "Grade 10 student building embedded PID balance controllers and rover telemetry",
    bio: "Grade 10 student passionate about mechatronics, microcontroller firmware, and sensor fusion. Enjoys turning noisy IMU readings into reliable closed-loop motion control.",
    schoolName: "Harborview Technical Secondary",
    grade: "Grade 10",
    location: "San Jose, CA",
    skills: ["C++", "ROS2", "Arduino", "CAD", "PID Control"],
    subjects: ["Robotics", "Engineering", "Computer Science"],
    researchInterests: ["Sensor Fusion", "Autonomous Navigation", "Embedded Systems"],
    researchExperience: [
      {
        title: "Robotics Controls Subteam Member",
        organization: "Harborview Robotics Team",
        description:
          "Implemented complementary filter orientation estimation and motor encoder odometry on STM32 microcontrollers.",
        duration: "Oct 2025 – Present",
      },
    ],
    publicLinks: {
      github: "https://github.com/buildemics-demo-kenji",
      portfolio: "https://example.org/students/kenji-takahashi",
    },
    isResearcher: false,
    showSchool: true,
    showGrade: true,
    showLocation: true,
    projects: [
      {
        title: "Two-Wheel IMU Balancer",
        description:
          "Custom PCB and C++ complementary-filter PID controller stabilizing a 3D-printed inverted pendulum chassis.",
        projectUrl: "https://github.com/buildemics-demo-kenji/imu-balancer",
        category: "Robotics",
        technologies: ["C++", "STM32", "KiCad"],
      },
      {
        title: "LoRa Rover Telemetry Logger",
        description:
          "Packetized battery voltage and wheel-encoder logger streaming CSV diagnostics to a laptop ground station.",
        projectUrl: null,
        category: "Robotics",
        technologies: ["C++", "Python", "Serial"],
      },
    ],
  },
  {
    email: "zara.okafor.demo@buildemics.org",
    slug: "zara-okafor",
    fullName: "Zara Okafor",
    headline: "Grade 12 student exploring graph coloring heuristics and combinatorics",
    bio: "Grade 12 student studying discrete mathematics, Ramsey-type bounds, and randomized graph algorithms. Writes expository notes and SageMath verification scripts.",
    schoolName: "Meadowbrook Collegiate",
    grade: "Grade 12",
    location: "Toronto, Canada",
    skills: ["SageMath", "Python", "LaTeX", "Combinatorics", "Proof Writing"],
    subjects: ["Mathematics", "Computer Science"],
    researchInterests: ["Extremal Graph Theory", "Probabilistic Method", "Algorithmic Combinatorics"],
    researchExperience: [
      {
        title: "Summer Math Circle Mentor",
        organization: "Meadowbrook Math Circle",
        description:
          "Prepared problem sets on invariants, pigeonhole arguments, and chromatic polynomials for middle-school participants.",
        duration: "Jun 2026 – Aug 2026",
      },
    ],
    publicLinks: {
      website: "https://example.org/students/zara-okafor",
    },
    isResearcher: false,
    showSchool: false,
    showGrade: true,
    showLocation: false,
    projects: [
      {
        title: "Chromatic Polynomial Visualizer",
        description:
          "Web-free SageMath and Python toolkit generating deletion-contraction trees for small planar graphs.",
        projectUrl: "https://example.org/projects/chromatic-poly",
        category: "Mathematics",
        technologies: ["Python", "SageMath", "NetworkX"],
      },
    ],
  },
  {
    email: "noah.kim.demo@buildemics.org",
    slug: "noah-kim",
    fullName: "Noah Kim",
    headline: "Grade 10 student building accessible developer tools and static web analyzers",
    bio: "Grade 10 student interested in programming language tooling, web accessibility auditing, and SQLite-backed local software.",
    schoolName: "Riverside STEM Academy",
    grade: "Grade 10",
    location: "Chicago, IL",
    skills: ["TypeScript", "React", "Next.js", "SQLite", "Accessibility"],
    subjects: ["Computer Science", "Software Engineering"],
    researchInterests: ["Program Analysis", "Web Accessibility", "Developer Tooling"],
    researchExperience: [
      {
        title: "Student Web Accessibility Auditor",
        organization: "Riverside Civic Tech Club",
        description:
          "Helped local nonprofit websites fix keyboard focus order, ARIA landmarks, and color contrast ratios.",
        duration: "Jan 2026 – Present",
      },
    ],
    publicLinks: {
      github: "https://github.com/buildemics-demo-noah",
    },
    isResearcher: false,
    showSchool: true,
    showGrade: true,
    showLocation: true,
    projects: [
      {
        title: "AriaLint CLI",
        description:
          "Static HTML and JSX checker flagging missing form labels, duplicate IDs, and non-descriptive link text.",
        projectUrl: "https://github.com/buildemics-demo-noah/arialint",
        category: "Computer Science",
        technologies: ["TypeScript", "Node.js", "AST"],
      },
    ],
  },
  {
    email: "sofia.petrova.demo@buildemics.org",
    slug: "sofia-petrova",
    fullName: "Sofia Petrova",
    headline: "Grade 9 student researching municipal transit equity and survey methodology",
    bio: "Grade 9 student examining how bus frequency and stop placement affect after-school program attendance among high schoolers. Combines public census tables with anonymized school travel surveys.",
    schoolName: "Central Humanities Magnet",
    grade: "Grade 9",
    location: "Boston, MA",
    skills: ["Survey Design", "QGIS", "Qualitative Coding", "Statistics", "R"],
    subjects: ["Social Science", "Geography"],
    researchInterests: ["Urban Mobility", "Youth Civic Access", "Mixed-Methods Research"],
    researchExperience: [
      {
        title: "Youth Transit Mapping Volunteer",
        organization: "Metro Youth Civic Lab",
        description:
          "Compiled GTFS bus headway intervals and mapped walk-shed distances around public high schools.",
        duration: "Mar 2026 – Present",
      },
    ],
    publicLinks: {
      portfolio: "https://example.org/students/sofia-petrova",
    },
    isResearcher: false,
    showSchool: true,
    showGrade: true,
    showLocation: false,
    projects: [
      {
        title: "After-School Transit Access Atlas",
        description:
          "Spatial analysis of 15-minute bus coverage across neighborhood libraries and high school campuses using open GTFS feeds.",
        projectUrl: "https://example.org/projects/transit-atlas",
        category: "Social Science",
        technologies: ["QGIS", "R", "GTFS"],
      },
    ],
  },
  {
    email: "daniel.mensah.demo@buildemics.org",
    slug: "daniel-mensah",
    fullName: "Daniel Mensah",
    headline: "Grade 11 student studying municipal green-bond yields and local solar incentives",
    bio: "Grade 11 student analyzing public finance mechanisms for community solar adoption and residential weatherization programs using open municipal budget records.",
    schoolName: "Westfield Preparatory School",
    grade: "Grade 11",
    location: "Atlanta, GA",
    skills: ["Econometrics", "Stata", "Python", "Pandas", "Policy Analysis"],
    subjects: ["Economics/Policy", "Mathematics"],
    researchInterests: ["Public Finance", "Energy Policy", "Municipal Incentives"],
    researchExperience: [
      {
        title: "Policy Debate Research Captain",
        organization: "Westfield Debate Society",
        description:
          "Led empirical literature reviews on state clean-energy rebates and municipal infrastructure financing.",
        duration: "Sep 2025 – Present",
      },
    ],
    publicLinks: {
      linkedin: "https://linkedin.com/in/buildemics-demo-daniel",
    },
    isResearcher: false,
    showSchool: true,
    showGrade: false,
    showLocation: true,
    projects: [
      {
        title: "Solar Rebate Elasticity Dataset",
        description:
          "Panel comparison of county-level rooftop solar permit counts before and after state rebate schedule updates.",
        projectUrl: "https://example.org/projects/solar-elasticity",
        category: "Economics/Policy",
        technologies: ["Python", "Pandas", "Statsmodels"],
      },
    ],
  },
  {
    email: "leila.hassan.demo@buildemics.org",
    slug: "leila-hassan",
    fullName: "Leila Hassan",
    headline: "Grade 10 student testing biodegradable starch-cellulose packaging composites",
    bio: "Grade 10 student experimenting with plant-derived biopolymer films, tensile testing jigs, and soil moisture biodegradation rates in a school chemistry lab.",
    schoolName: "Cedar Ridge Science High",
    grade: "Grade 10",
    location: "Minneapolis, MN",
    skills: ["Polymer Chemistry", "Tensile Testing", "Microscopy", "Python", "Lab Documentation"],
    subjects: ["Materials Science", "Chemistry"],
    researchInterests: ["Biopolymers", "Sustainable Packaging", "Composite Mechanics"],
    researchExperience: [
      {
        title: "Materials Club Lab Coordinator",
        organization: "Cedar Ridge Chemistry Society",
        description:
          "Standardized casting molds and mass-loss logging protocols for student biopolymer film experiments.",
        duration: "Nov 2025 – Present",
      },
    ],
    publicLinks: {
      website: "https://example.org/students/leila-hassan",
    },
    isResearcher: false,
    showSchool: true,
    showGrade: true,
    showLocation: true,
    projects: [
      {
        title: "Cornstarch-Cellulose Film Tensile Study",
        description:
          "Measured elongation at break and 28-day compost mass loss across glycerol plasticizer concentrations.",
        projectUrl: "https://example.org/projects/starch-cellulose-film",
        category: "Materials Science",
        technologies: ["Lab Instrumentation", "Python", "Matplotlib"],
      },
    ],
  },
];

async function main() {
  const seedPassword = process.env.SEED_DEMO_PASSWORD?.trim() || "BuildemicsDemo!2026";
  const passwordHash = await bcrypt.hash(seedPassword, 10);

  // 1. Seed 1 Demo Admin (private profile, ADMIN role)
  const adminUser = await prisma.user.upsert({
    where: { email: "admin@buildemics.org" },
    update: {
      role: "ADMIN",
      passwordHash,
    },
    create: {
      email: "admin@buildemics.org",
      passwordHash,
      role: "ADMIN",
    },
  });

  await prisma.profile.upsert({
    where: { userId: adminUser.id },
    update: {
      fullName: "Buildemics Admin",
      slug: "buildemics-admin",
      headline: "Platform Administrator",
      bio: "Internal administrator account for verifying Buildemics Researcher status.",
      consentGiven: false,
      consentAt: null,
      isPublic: false,
      isResearcher: false,
      isDemo: true,
      showSchool: false,
      showGrade: false,
      showEmail: false,
      showLocation: false,
    },
    create: {
      userId: adminUser.id,
      fullName: "Buildemics Admin",
      slug: "buildemics-admin",
      headline: "Platform Administrator",
      bio: "Internal administrator account for verifying Buildemics Researcher status.",
      consentGiven: false,
      consentAt: null,
      isPublic: false,
      isResearcher: false,
      isDemo: true,
      showSchool: false,
      showGrade: false,
      showEmail: false,
      showLocation: false,
    },
  });

  // 2. Seed 1 Test Student (default-OFF consent, private profile)
  const testStudent = await prisma.user.upsert({
    where: { email: "student@buildemics.org" },
    update: {
      role: "STUDENT",
      passwordHash,
    },
    create: {
      email: "student@buildemics.org",
      passwordHash,
      role: "STUDENT",
    },
  });

  await prisma.profile.upsert({
    where: { userId: testStudent.id },
    update: {
      fullName: "Test Student",
      slug: "test-student",
      headline: "",
      bio: "",
      consentGiven: false,
      consentAt: null,
      isPublic: false,
      isResearcher: false,
      isDemo: false,
      showSchool: true,
      showGrade: true,
      showEmail: false,
      showLocation: false,
    },
    create: {
      userId: testStudent.id,
      fullName: "Test Student",
      slug: "test-student",
      headline: "",
      bio: "",
      consentGiven: false,
      consentAt: null,
      isPublic: false,
      isResearcher: false,
      isDemo: false,
      showSchool: true,
      showGrade: true,
      showEmail: false,
      showLocation: false,
    },
  });

  // 3. Seed 10 Fictional Demo Student Profiles (idempotent upserts + deterministic project IDs)
  for (const demo of DEMO_STUDENTS) {
    const user = await prisma.user.upsert({
      where: { email: demo.email },
      update: {
        role: "STUDENT",
        passwordHash,
      },
      create: {
        email: demo.email,
        passwordHash,
        role: "STUDENT",
      },
    });

    const profile = await prisma.profile.upsert({
      where: { userId: user.id },
      update: {
        fullName: demo.fullName,
        slug: demo.slug,
        headline: demo.headline,
        bio: demo.bio,
        schoolName: demo.schoolName,
        grade: demo.grade,
        location: demo.location,
        skills: demo.skills,
        subjects: demo.subjects,
        researchInterests: demo.researchInterests,
        researchExperience: demo.researchExperience as unknown as object[],
        publicLinks: demo.publicLinks as unknown as object,
        consentGiven: true,
        consentAt: DEMO_CONSENT_DATE,
        isPublic: true,
        isResearcher: demo.isResearcher,
        isDemo: true,
        showSchool: demo.showSchool,
        showGrade: demo.showGrade,
        showEmail: false,
        showLocation: demo.showLocation,
      },
      create: {
        userId: user.id,
        fullName: demo.fullName,
        slug: demo.slug,
        headline: demo.headline,
        bio: demo.bio,
        schoolName: demo.schoolName,
        grade: demo.grade,
        location: demo.location,
        skills: demo.skills,
        subjects: demo.subjects,
        researchInterests: demo.researchInterests,
        researchExperience: demo.researchExperience as unknown as object[],
        publicLinks: demo.publicLinks as unknown as object,
        consentGiven: true,
        consentAt: DEMO_CONSENT_DATE,
        isPublic: true,
        isResearcher: demo.isResearcher,
        isDemo: true,
        showSchool: demo.showSchool,
        showGrade: demo.showGrade,
        showEmail: false,
        showLocation: demo.showLocation,
      },
    });

    const expectedProjectIds: string[] = [];
    for (let idx = 0; idx < demo.projects.length; idx++) {
      const proj = demo.projects[idx];
      const projectId = `seed-proj-${demo.slug}-${idx}`;
      expectedProjectIds.push(projectId);

      await prisma.project.upsert({
        where: { id: projectId },
        update: {
          profileId: profile.id,
          title: proj.title,
          description: proj.description,
          projectUrl: proj.projectUrl,
          category: proj.category,
          technologies: proj.technologies,
        },
        create: {
          id: projectId,
          profileId: profile.id,
          title: proj.title,
          description: proj.description,
          projectUrl: proj.projectUrl,
          category: proj.category,
          technologies: proj.technologies,
        },
      });
    }

    // Remove stale seeded projects for this slug without touching user-created projects
    await prisma.project.deleteMany({
      where: {
        profileId: profile.id,
        id: {
          startsWith: `seed-proj-${demo.slug}-`,
          notIn: expectedProjectIds,
        },
      },
    });
  }

  console.log("Seed completed: 1 admin, 1 test student, 10 demo student profiles (3 Buildemics Researchers).");
}

main()
  .catch((err) => {
    console.error("Seed error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
